#!/usr/bin/env python3
"""Draws out "back up": holds the vowels of the raw takes and leaves the consonants at full speed.

Works on undoctored takes in $VOICE_BUILD/raw_backup (<id>.<seed>.npy, 24 kHz), inside the same WORLD pass that
widens the pitch, so nothing is resynthesised twice. Usage: drawl.py [id,id...] ; then `generate.py finalize --only drawl`.
"""
import json, re, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
sys.dont_write_bytecode = True
import generate as G

RAW, OUT = G.BUILD / "raw_backup", G.BUILD / "cand_drawl"
# Seconds each vowel lasts in the finished line: one (back, up) per "back up" in the script, in order. None = leave alone.
S = (.30, .36)
HOLD = {
    "backup_01": [(.55, .85)], "backup_02": [(.38, .45), (.42, .5), (.55, .9)], "backup_03": [S, S, S, (.55, .9)],
    "backup_04": [(.5, .7)], "backup_05": [(.75, 1.0)], "title_01": [(.9, 1.3)], "backup_07": [(.5, .65), (.4, .42)],
    "backup_08": [(.4, .5), (.32, .34), (.5, .55)], "backup_09": [(.55, .8)], "backup_10": [(.45, .5)],
    "backup_11": [(None, .6)], "backup_13": [S, S, S, S, (.5, .75)], "backup_14": [(.4, .5), (.45, .5)],
    "backup_15": [(.5, .65), (.6, .95)], "backup_17": [(.65, 1.0)], "backup_18": [(None, .6)], "probe_01": [(.35, .55)],
    "win_03": [(None, .7)], "lose_01": [(.45, .7)], "m6_weed": [(.45, .6), (None, .5)],
    "backup_19": [(.6, .9)], "backup_20": [(.55, .8)], "backup_21": [(.5, .5)], "backup_22": [(.65, 1.0)], "backup_23": [(.7, 1.05)],
    "backup_24": [(.6, .95)], "backup_25": [(.5, .8)], "backup_27": [(.6, .95)], "backup_28": [(None, .8)], "backup_29": [(.55, .9)],
    "backup_31": [(.38, .42), (.45, .5), (.55, .65)], "backup_32": [(.6, 1.0)], "backup_33": [(.55, .85)], "backup_34": [(.75, 1.15)],
    "backup_36": [(.55, .85)], "backup_37": [(.6, .85)], "backup_40": [(.55, .9)], "again_05": [(.55, .9)], "again_06": [(.6, 1.0)],
}
FP = 0.005


def pairs(words):
    """(start of back, end of back, end of up) for every "back up" / "backing up" heard."""
    w = [(re.sub(r"[^a-z]", "", x.word.lower()), x.start, x.end) for x in words]
    return [(a[1], a[2], b[2]) for a, b in zip(w, w[1:]) if re.fullmatch(r"ba+c?k(ing)?", a[0]) and re.fullmatch(r"u+p", b[0])]


def nucleus(e, v, a, b):
    """Longest voiced run within 10 dB of the loudest frame between a and b."""
    a, b = max(0, a), min(len(e), b)
    if b - a < 6: return None
    ok = v[a:b] & (e[a:b] > e[a:b].max() - 10)
    best = cur = None
    for i, k in enumerate(np.append(ok, False)):
        if k: cur = i if cur is None else cur
        elif cur is not None:
            if best is None or i - cur > best[1] - best[0]: best = (cur, i)
            cur = None
    return (a + best[0], a + best[1]) if best and best[1] - best[0] >= 5 else None


def hold(raw, sr, cfg, marks, want, rng):
    import pyworld as pw
    from scipy.ndimage import uniform_filter1d, gaussian_filter1d
    x = G.resample(raw, sr, G.SR).astype(np.float64)
    f0, t = pw.harvest(x, G.SR, f0_floor=110, f0_ceil=800, frame_period=FP * 1000)
    sp, ap = pw.cheaptrick(x, f0, t, G.SR), pw.d4c(x, f0, t, G.SR)
    v = f0 > 0; lf = np.log(f0[v]); med = np.median(lf)
    sm = uniform_filter1d(lf, size=41, mode="nearest")
    f2 = f0.copy(); f2[v] = np.exp(med + (sm - med) * cfg["gain"] + (lf - sm) * 1.3 + cfg["lift"] / 12 * np.log(2))
    e = 10 * np.log10(sp.sum(1) + 1e-12); e = gaussian_filter1d(e, 1)
    runs = []
    for (a, m, b), (wa, wb) in zip(marks, want):
        A, M, E = (int(round(s / FP)) for s in (a, m, b))
        # The k of "back" is the quietest moment near where the recogniser put the word break.
        lo, hi = max(A + 6, M - 16), min(E - 6, M + 24)
        if hi > lo: M = lo + int(np.argmin(e[lo:hi]))
        last = len(runs) >= 2 * len(want) - 2
        for w, p, q, up in ((wa, A - 8, M, 0), (wb, M, E + 12, 1)):
            n = nucleus(e, v, p, q) if w else None
            if w and not n: return None, 0
            if n: runs.append((*n, w * cfg["tempo"], up, last))
    # Shape of a shout: leaps to its note, wavers, then drops away. "Up" sits above "back" and the last one is highest.
    src, note, rough = [], [], []
    at = 0
    for a, b, secs, up, last in sorted(runs):
        n = b - a; tot = int(secs / FP)
        if a < at: return None, 0
        src += list(range(at, a)); note += [np.nan] * (a - at); rough += [0.] * (a - at)
        if tot <= n:
            src += list(range(a, b)); note += [np.nan] * n; rough += [0.] * n
        else:
            i, o = max(2, int(n * .3)), max(2, int(n * .25))       # onset and release keep their own speed
            k = tot - i - o; u = np.linspace(0, 1, k)
            # A held shout is never still: the mouth drifts, the pitch climbs, shakes and frays.
            walk = gaussian_filter1d(rng.standard_normal(k), 5); walk *= 1.6 / (walk.std() + 1e-9)
            body = np.clip(a + i + u * (n - i - o - 1) + walk * np.sin(np.pi * u), a + 1, b - 2)
            u = np.linspace(0, 1, tot); sec = np.arange(tot) * FP
            drift = gaussian_filter1d(rng.standard_normal(tot), 14); drift /= drift.std() + 1e-9
            jit = gaussian_filter1d(rng.standard_normal(tot), 2); jit /= jit.std() + 1e-9
            top = 12 * np.log2(cfg["f0"] / 100) + (3.2 if up else 1.0) + (1.6 if last else 0) + rng.uniform(-.7, .7)
            arc = np.interp(u, [0, .14, .45, .8, 1], [-3.5, 0, .9 if up else .3, .4 if up else -.8, -4 if up else -2.5])
            note += list(top + arc + .55 * drift + .3 * u * np.sin(2 * np.pi * 5.3 * sec + rng.uniform(0, 6)) + .14 * jit)
            rough += list(np.interp(u, [0, .2, .85, 1], [0, .6, 1, .3]))
            src += list(range(a, a + i)) + list(body) + list(range(b - o, b))
        at = b
    n = len(f2) - at; src += list(range(at, len(f2))); note += [np.nan] * n; rough += [0.] * n
    src, note = np.array(src, float), np.array(note)
    lo = np.floor(src).astype(int); hi = np.minimum(lo + 1, len(f2) - 1); fr = src - lo
    fa, fb = f2[lo], f2[hi]
    f = np.where((fa > 0) & (fb > 0), np.exp((1 - fr) * np.log(fa + 1e-9) + fr * np.log(fb + 1e-9)), np.where(fr < .5, fa, fb))
    held = ~np.isnan(note); f = np.where(held, 100 * 2 ** (np.nan_to_num(note) / 12), f)
    S2 = np.exp((1 - fr)[:, None] * np.log(sp[lo] + 1e-16) + fr[:, None] * np.log(sp[hi] + 1e-16))
    A2 = np.clip((1 - fr)[:, None] * ap[lo] + fr[:, None] * ap[hi], 0, 1)
    y = pw.synthesize(np.clip(f, 0, 950), S2.copy(order="C"), A2.copy(order="C"), G.SR, FP * 1000).astype(np.float32)
    # Throat rasp: loudness flutters at 45 to 95 Hz while he holds the note.
    from scipy.signal import butter, sosfiltfilt
    g = sosfiltfilt(butter(2, [45, 95], "bp", fs=G.SR, output="sos"), rng.standard_normal(len(y))); g /= g.std() + 1e-9
    env = np.interp(np.arange(len(y)) / G.SR, np.arange(len(rough)) * FP, rough)
    return (y * np.clip(1 + .17 * env * g, .3, 1.7)).astype(np.float32), len(runs)


def job(lid):
    from faster_whisper import WhisperModel
    asr = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4)
    line = next(l for l in G.load_lines() if l["id"] == lid); cfg = G.WEED[line["scream"]]; want = HOLD[lid]
    said = re.sub(r"\b[Bb]a+ck", "back", re.sub(r"\bu+p\b", "up", line["text"]))
    cands = []
    for f in sorted(RAW.glob(f"{lid}.*.npy")):
        raw = np.load(f); x16 = G.resample(raw / (np.abs(raw).max() + 1e-9), 24000, 16000)
        hear = lambda y: list(asr.transcribe(y, language="en", beam_size=5, word_timestamps=True)[0])
        ws = [w for s in hear(x16) for w in (s.words or [])]
        mk = pairs(ws)
        if len(mk) != len(want): print(lid, f.name, "heard", len(mk), "of", len(want), "back ups"); continue
        y, n = hold(raw, 24000, cfg, mk, want, np.random.default_rng(5))
        if y is None: print(lid, f.name, "no clear vowels"); continue
        y = G.process_weed(y, G.SR, cfg, widen=False)
        t = " ".join(s.text for s in hear(G.resample(y / np.abs(y).max() * .9, G.SR, 16000))).strip()
        m = G.match_score(said, t); mt = G.weed_metrics(y, G.SR, said); w = OUT / f"{f.stem}.wav"; G.write_wav(w, y, G.SR)
        cands.append(dict(wav=str(w), match=round(m, 3), dur=round(len(y) / G.SR, 2), ok=bool(m >= .8), heard=t, score=round(2 * m + min(mt["rng"], 20) / 20 + min(max(mt["hi_lo"] + 4, 0), 8) / 8, 3), **mt))
    OUT.mkdir(exist_ok=True); json.dump({"id": lid, "cands": cands}, open(OUT / f"{lid}.json", "w"), indent=1)
    b = max(cands, key=lambda c: (c["ok"], c["score"]), default=None)
    return f"{lid}: " + (f"{b['dur']}s f0 {b['f0med']}/{b['f0p95']} match {b['match']} {'ok' if b['ok'] else 'WEAK'} | {b['heard']}  ({len(cands)} takes)" if b else "NOTHING USABLE")


if __name__ == "__main__":
    ids = sys.argv[1].split(",") if len(sys.argv) > 1 else list(HOLD); OUT.mkdir(exist_ok=True)
    with ProcessPoolExecutor(4) as p:
        for r in p.map(job, ids): print(r, flush=True)
