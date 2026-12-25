#!/usr/bin/env python3
"""Generate the voice lines for Weed Trimmer (parody game) fully locally on CPU.

Weed Trimmer (the storm chaser): Qwen3-TTS (Apache-2.0). The identity is an
original synthetic voice made with Qwen3-TTS-12Hz-1.7B-VoiceDesign from a text
description (tools/voice/weed_ref.wav is the chosen take); every line is then
made with Qwen3-TTS-12Hz-1.7B-Base cloning that synthetic clip, followed by DSP
(WORLD pitch widening, tempo, compression, saturation, presence, cabin slap).
No real person is cloned or used as a reference.
Dana and Earl: Resemble AI Chatterbox TTS (MIT) conditioned on synthetic Kokoro-82M
references (unchanged; finalize never rewrites them).
Quality gate (all voices): faster-whisper transcript check + for weed F0/rate/
brightness metrics and resemblyzer speaker-consistency, several seeds per line.

Steps (see README.md):
  generate.py refs                       Kokoro refs for dana/earl; weed ref = weed_ref.wav (or --design-weed)
  generate.py synth --shard I/N          dana/earl lines (Chatterbox venv)
  generate.py weed [--seeds N]           weed lines with Qwen3-TTS (venv2), picks best seed
  generate.py finalize                   normalise, encode mp3, write manifest.json (weed only; --all = every line)
"""
import argparse, difflib, json, os, re, subprocess, sys, tempfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent.parent
OUT = PROJECT / "public" / "audio" / "vo"
BUILD = Path(os.environ.get("VOICE_BUILD", "voice-build"))
REFS, CAND, WCAND = BUILD / "refs", BUILD / "cand", BUILD / "cand_qwen"
SR = 44100
MAX_TRIES = 4

# Reference voices: Kokoro stock voices (synthetic, Apache-2.0).
REF_VOICES = {"earl": ("am_fenrir", 0.85), "dana": ("af_nicole", 1.0)}
REF_TEXT = ("The storm is coming in from the southwest, and we need to keep moving "
            "along the road before it gets any closer to us.")

# Weed voice (Qwen3-TTS). Identity = synthetic VoiceDesign clip, cloned per line.
QWEN_DESIGN = "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign"
QWEN_BASE = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"
WEED_REF = HERE / "weed_ref.wav"
WEED_REF_TEXT = "This is insane! This is absolutely insane!"
WEED_DESIGN_PROMPT = ("An American man in his early 40s, light tenor voice, slight upper-Midwestern accent. SCREAMING at the top "
                      "of his lungs over howling wind, thrilled and breathless, hoarse and raspy, very fast, high pitched and "
                      "rising, voice cracking upward at the end of each phrase, pure manic exhilaration.")
WEED_DESIGN_SEED = 11
# Drawn-out yells: id -> (elongated text for the TTS, spoken text for the check, short text to time-stretch, stretch tempo, min dur)
STRETCH = {"backup_05": ("Baaaack uuuup!", "Back up!", "Back up!", 0.42, 1.9),
           "title_01": ("Baaaaaack uuuuuup!", "Back up!", "Back up!", 0.45, 2.0)}
# Respellings the TTS reads more clearly on odd-numbered seeds (the check still uses the script text, which is untouched).
WEED_ALT = {"haz_bale": "Hay-bale!", "haz_pole": "Pow-er pole! Pole! Pole!", "haz_hail": "Go-rilla hail! Go-rilla hail!",
            "trailer_01": "Jack-knife! You're jack-knifing!", "lose_02": "Wurth it!"}
# per scream level: tempo, WORLD F0 spread gain, F0 lift (semitones), end-of-phrase crack (st), drive, presence dB, slap
WEED = {3: dict(tempo=1.35, gain=1.3, lift=0.0, crack=2.5, drive=3.0, pres=5.0, slap=0.18, f0=290),
        2: dict(tempo=1.18, gain=1.2, lift=-4.0, crack=1.2, drive=2.2, pres=3.5, slap=0.14, f0=205)}
RADIO = {"dana": dict(ex=0.35, cfg=0.5), "earl": dict(ex=0.4, cfg=0.5)}


def load_lines():
    return json.load(open(HERE / "lines.json"))["lines"]


# ----------------------------------------------------------------- DSP
def ffmpeg(args):
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y"] + args, check=True)


def resample(x, sr_in, sr_out):
    from scipy.signal import resample_poly
    from math import gcd
    g = gcd(sr_in, sr_out)
    return resample_poly(x, sr_out // g, sr_in // g).astype(np.float32)


def write_wav(path, x, sr):
    import soundfile as sf
    sf.write(str(path), x, sr, subtype="FLOAT")


def read_wav(path):
    import soundfile as sf
    x, sr = sf.read(str(path), dtype="float32")
    return (x.mean(axis=1) if x.ndim > 1 else x), sr


def ff_filter(x, sr, af):
    with tempfile.TemporaryDirectory() as d:
        a, b = Path(d) / "a.wav", Path(d) / "b.wav"
        write_wav(a, x, sr)
        ffmpeg(["-i", str(a), "-af", af, "-c:a", "pcm_f32le", str(b)])
        y, _ = read_wav(b)
    return y


def peaking(x, sr, f0, gain_db, q=1.0):
    from scipy.signal import lfilter
    A = 10 ** (gain_db / 40); w = 2 * np.pi * f0 / sr; al = np.sin(w) / (2 * q)
    b = [1 + al * A, -2 * np.cos(w), 1 - al * A]; a = [1 + al / A, -2 * np.cos(w), 1 - al / A]
    return lfilter(np.array(b) / a[0], np.array(a) / a[0], x).astype(np.float32)


def tube(x, drive):
    """Asymmetric tanh: adds even+odd harmonics like a warm tube stage."""
    bias = 0.12
    y = np.tanh(drive * x + bias) - np.tanh(bias)
    return (y / (np.max(np.abs(y)) + 1e-9) * np.max(np.abs(x))).astype(np.float32)


def trim_pad(x, sr, ms=30, floor_db=-42, tail_ms=None):
    pk = np.max(np.abs(x)) + 1e-9
    idx = np.where(np.abs(x) > pk * 10 ** (floor_db / 20))[0]
    if len(idx) == 0:
        return x
    a, b = idx[0], idx[-1] + 1
    pad = lambda m: np.zeros(int(sr * m / 1000), np.float32)
    return np.concatenate([pad(ms), x[a:b], pad(tail_ms or ms)])


def squelch(x, sr, level):
    """Short radio squelch click at each end, living inside the ~30 ms pads."""
    rng = np.random.default_rng(7)
    n = int(sr * 0.016)
    env = np.exp(-np.arange(n) / (sr * 0.004))
    burst = rng.standard_normal(n).astype(np.float32) * env
    from scipy.signal import butter, sosfilt
    burst = sosfilt(butter(2, 1200, "hp", fs=sr, output="sos"), burst).astype(np.float32)
    burst *= level / (np.max(np.abs(burst)) + 1e-9)
    y = x.copy()
    y[:n] += burst
    y[-n:] += burst[::-1] * 0.8
    return y


def world_widen(x, sr, gain=1.3, lift=0.0, crack=2.0):
    """Widen the F0 contour around its own smoothed trend, optional lift, upward crack on phrase ends."""
    import pyworld as pw
    from scipy.ndimage import uniform_filter1d
    x = x.astype(np.float64)
    f0, t = pw.harvest(x, sr, f0_floor=110, f0_ceil=800, frame_period=5.0)
    sp, ap = pw.cheaptrick(x, f0, t, sr), pw.d4c(x, f0, t, sr)
    v = f0 > 0
    if v.sum() < 10:
        return x.astype(np.float32)
    lf = np.log(f0[v]); med = np.median(lf)
    sm = uniform_filter1d(lf, size=41, mode="nearest")
    f2 = f0.copy(); f2[v] = np.exp(med + (sm - med) * gain + (lf - sm) * 1.3 + lift / 12 * np.log(2))
    idx = np.where(v)[0]; ends = list(idx[np.where(np.diff(idx) > 8)[0]]) + [idx[-1]]
    for e in ends:
        n = min(16, e); seg = slice(e - n + 1, e + 1)
        f2[seg] = np.where(v[seg], f2[seg] * 2 ** (np.linspace(0, crack, n) / 12), f2[seg])
    return pw.synthesize(np.clip(f2, 0, 950), sp, ap, sr, 5.0).astype(np.float32)


def process_weed(raw, sr, cfg, stretch=None, widen=True):
    x = resample(raw, sr, SR)
    if widen:
        x = world_widen(x, SR, cfg["gain"], cfg["lift"], cfg["crack"])
    tempo = stretch if stretch else cfg["tempo"]
    x = ff_filter(x, SR, f"rubberband=tempo={tempo}:formant=preserved:pitchq=quality")
    x = ff_filter(x, SR, "highpass=f=140,acompressor=threshold=0.05:ratio=8:attack=3:release=60:makeup=4,"
                         "acompressor=threshold=0.12:ratio=5:attack=1:release=40")
    x = tube(x / (np.max(np.abs(x)) + 1e-9), cfg["drive"])
    x = peaking(x, SR, 2800, cfg["pres"], q=0.8)   # shouted-speech 1-4 kHz energy
    x = peaking(x, SR, 1500, 2.5, q=0.8)
    x = peaking(x, SR, 250, -4.0, q=0.8)
    d = int(SR * 0.04)  # small cabin slap
    y = np.zeros(len(x) + d, np.float32); y[:len(x)] += x; y[d:] += x * cfg["slap"]
    return trim_pad(y, SR, 30)


def weed_metrics(x, sr, text):
    """F0 median/p95/range (st), syllable rate, HNR, 1-4 kHz vs 100-1000 Hz energy (dB), longest internal gap (s)."""
    import parselmouth
    from parselmouth.praat import call
    s = parselmouth.Sound(x.astype(np.float64), sr)
    f = s.to_pitch_ac(time_step=0.01, pitch_floor=100, pitch_ceiling=900).selected_array["frequency"]; f = f[f > 0]
    if len(f) < 5:
        f = np.full(5, 100.0)
    try:
        hnr = float(call(s.to_harmonicity_cc(0.01, 100, 0.1, 1.0), "Get mean", 0, 0))
    except Exception:
        hnr = float("nan")
    X = np.abs(np.fft.rfft(x)) ** 2; fr = np.fft.rfftfreq(len(x), 1 / sr)
    hl = 10 * np.log10(X[(fr >= 1000) & (fr < 4000)].sum() / (X[(fr >= 100) & (fr < 1000)].sum() + 1e-12) + 1e-12)
    e = np.abs(x); idx = np.where(e > e.max() * 0.02)[0]
    act = (idx[-1] - idx[0]) / sr if len(idx) else len(x) / sr
    syl = sum(max(1, len(re.findall(r"[aeiouy]+", w.lower()))) for w in re.findall(r"[A-Za-z']+", text))
    fl = int(sr * 0.02); n = len(x) // fl
    r = np.sqrt((x[:n * fl].reshape(n, fl) ** 2).mean(1)) + 1e-9
    quiet = 20 * np.log10(r / r.max()) < -40
    gap = run = 0
    nz = np.where(~quiet)[0]
    for q in (quiet[nz[0]:nz[-1] + 1] if len(nz) else []):
        run = run + 1 if q else 0
        gap = max(gap, run)
    return dict(f0med=round(float(np.median(f))), f0p95=round(float(np.percentile(f, 95))),
                rng=round(float(12 * np.log2(np.percentile(f, 95) / np.percentile(f, 5))), 1), hnr=round(hnr, 1),
                hi_lo=round(float(hl), 1), syl_s=round(syl / max(act, 0.1), 1), gap=round(gap * 0.02, 2))


def process_radio(raw, sr, cfg=None):
    from scipy.signal import butter, sosfilt
    x = resample(raw, sr, SR)
    x = ff_filter(x, SR, "acompressor=threshold=0.08:ratio=4:attack=5:release=120:makeup=3")
    x = sosfilt(butter(4, [300, 3400], "bp", fs=SR, output="sos"), x).astype(np.float32)
    x = tube(x / (np.max(np.abs(x)) + 1e-9), 1.6)
    x = trim_pad(x, SR, 30)
    return squelch(x, SR, 0.3 * np.max(np.abs(x)))


# ----------------------------------------------------------------- checking
def norm_words(s):
    s = s.lower().replace("’", "'")
    s = re.sub(r"\$?(\d[\d,]*)", lambda m: {"4,000": "four thousand", "4000": "four thousand"}.get(m.group(1), m.group(1)), s)
    s = re.sub(r"multi-?\s?vor-?tex", "multi vortex", s)
    for x, y in (("stove pipe", "stovepipe"), ("mothership", "mother ship"), ("seatbelt", "seat belt")): s = s.replace(x, y)
    s = re.sub(r"\bgo(l?f|ff|th|ugh)[ -]?balls\b", "golf balls", s.replace("60", "sixty").replace("70", "seventy"))
    s = s.replace("okay", "ok").replace("jackknifeing", "jackknifing").replace("hay", "hey")  # ASR spelling / homophones
    return re.findall(r"[a-z0-9']+", s)


def match_score(expected, heard):
    e, h = norm_words(expected), norm_words(heard)
    if not e:
        return 0.0
    # repeated shouted phrases get merged/split by whisper, so compare de-duplicated too
    r1 = difflib.SequenceMatcher(None, e, h).ratio()
    dd = lambda w: [t for i, t in enumerate(w) if i == 0 or t != w[i - 1]]
    r2 = difflib.SequenceMatcher(None, dd(e), dd(h)).ratio()
    return max(r1, r2)


def expect_dur(line):
    n = len(line["text"].split())
    return (0.45 + 0.36 * n) * (1.0 if line["who"] != "earl" else 1.3)


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9)


# ----------------------------------------------------------------- commands
def cmd_refs(_):
    import soundfile as sf
    from kokoro import KPipeline
    REFS.mkdir(parents=True, exist_ok=True)
    p = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")
    for who, (voice, speed) in REF_VOICES.items():
        a = np.concatenate([c[2].numpy() for c in p(REF_TEXT, voice=voice, speed=speed)])
        sf.write(REFS / f"{who}.wav", a, 24000)
        print("ref", who, voice, len(a) / 24000)


def cmd_synth(a):
    import torch
    from chatterbox.tts import ChatterboxTTS
    from faster_whisper import WhisperModel
    i, n = map(int, a.shard.split("/"))
    torch.set_num_threads(a.threads)
    CAND.mkdir(parents=True, exist_ok=True)
    allowed = [l for l in load_lines() if l["who"] != "weed"]   # weed lines: see cmd_weed
    lines = [l for k, l in enumerate(allowed) if k % n == i]
    if a.only:
        lines = [l for l in lines if l["id"] in a.only.split(",")]
    tts = ChatterboxTTS.from_pretrained(device="cpu")
    asr = WhisperModel("base", device="cpu", compute_type="int8", cpu_threads=2)
    for line in lines:
        lid, who, sc = line["id"], line["who"], line["scream"]
        res_path = CAND / f"{lid}.json"
        if res_path.exists() and not a.redo:
            continue
        text = SOFT_TEXT.get(lid, line["text"]) if a.soft else line["text"]
        expect_text = line["text"]
        edur = expect_dur(line)
        best = None
        for t in range(MAX_TRIES):
            seed = (5000 if a.soft else 0) + 1000 * (t + 1) + sum(map(ord, lid)) % 997
            cfg = dict(RADIO[who])
            if a.soft:
                cfg["ex"] = min(cfg["ex"], 1.1) - 0.1 * t
            elif t >= 2:
                cfg["ex"] = max(0.3, cfg["ex"] - 0.15 * (t - 1))  # calmer = more intelligible
            torch.manual_seed(seed); np.random.seed(seed)
            wav = tts.generate(text, audio_prompt_path=str(REFS / f"{who}.wav"),
                               exaggeration=cfg["ex"], cfg_weight=cfg["cfg"]).squeeze(0).numpy()
            raw_dur = len(wav) / tts.sr
            y = process_radio(wav, tts.sr)
            dur = len(y) / SR
            y16 = resample(y / (np.max(np.abs(y)) + 1e-9) * 0.9, SR, 16000)
            segs, _ = asr.transcribe(y16, language="en", beam_size=1)
            heard = " ".join(s.text for s in segs).strip()
            m = match_score(expect_text, heard)
            en = rms_db(y)
            ok = m >= 0.8 and dur <= 2.2 * edur and dur >= 0.25 and en > -45
            cand = dict(id=lid, seed=seed, tries=t + 1, match=round(m, 3), dur=round(dur, 2), rms=round(float(en), 1),
                        heard=heard, ok=bool(ok))
            wpath = CAND / f"{lid}.{'s' if a.soft else 't'}{t}.wav"
            write_wav(wpath, y, SR)
            cand["wav"] = str(wpath)
            key = (cand["ok"], cand["match"] if dur <= 2.2 * edur else cand["match"] - 1, cand["rms"])
            if best is None or key > best[0]:
                best = (key, cand)
            print(f"{lid} try{t} match={m:.2f} dur={dur:.2f}/{edur:.2f} rms={en:.1f} ok={ok} heard={heard!r}", flush=True)
            if ok:
                break
        best[1]["tries"] = t + 1
        if a.soft and res_path.exists():
            old = json.load(open(res_path))
            if (old["ok"], old["match"], old["rms"]) >= (best[1]["ok"], best[1]["match"], best[1]["rms"]):
                continue
        json.dump(best[1], open(res_path, "w"), indent=1)


def weed_expect(line):
    return 0.25 + 0.24 * len(line["text"].split())      # seconds, after the tempo-up


def cmd_design_weed(_):
    """Re-create the synthetic weed identity clip (only needed if weed_ref.wav is lost)."""
    import torch, soundfile as sf
    from qwen_tts import Qwen3TTSModel
    m = Qwen3TTSModel.from_pretrained(QWEN_DESIGN, device_map="cpu", dtype=torch.float32)
    torch.manual_seed(WEED_DESIGN_SEED)
    w, sr = m.generate_voice_design(text=WEED_REF_TEXT, language="English", instruct=WEED_DESIGN_PROMPT)
    sf.write(str(BUILD / "weed_ref_new.wav"), w[0], sr)
    print("wrote", BUILD / "weed_ref_new.wav", "- audition it, then copy over tools/voice/weed_ref.wav")


def cmd_weed(a):
    import torch
    from qwen_tts import Qwen3TTSModel
    from faster_whisper import WhisperModel
    from resemblyzer import VoiceEncoder, preprocess_wav
    torch.set_num_threads(a.threads)
    WCAND.mkdir(parents=True, exist_ok=True)
    lines = [l for l in load_lines() if l["who"] == "weed"]
    if a.only:
        lines = [l for l in lines if l["id"] in a.only.split(",")]
    tts = Qwen3TTSModel.from_pretrained(QWEN_BASE, device_map="cpu", dtype=torch.float32)
    vp = tts.create_voice_clone_prompt(ref_audio=str(WEED_REF), ref_text=WEED_REF_TEXT, x_vector_only_mode=False)
    asr = WhisperModel("base", device="cpu", compute_type="int8", cpu_threads=min(4, a.threads))
    _load = torch.load   # resemblyzer's bundled (trusted) checkpoint predates weights_only=True default
    torch.load = lambda *a_, **k: _load(*a_, **{**k, "weights_only": False})
    enc = VoiceEncoder("cpu")
    torch.load = _load
    emb = lambda y: enc.embed_utterance(preprocess_wav(resample(y / (np.max(np.abs(y)) + 1e-9) * 0.9, SR, 16000), source_sr=16000))
    rx, rsr = read_wav(WEED_REF)
    ref_emb = emb(process_weed(rx, rsr, WEED[3]))
    def state(line):
        p = WCAND / f"{line['id']}.json"
        return json.load(open(p)) if p.exists() and not a.redo else {"id": line["id"], "cands": []}
    book = {l["id"]: state(l) for l in lines}
    def wants(line):
        c = book[line["id"]]["cands"]
        return len(c) < a.max_seeds and not (len(c) >= a.seeds and any(x["ok"] for x in c))
    # Lines of about the same length are spoken together: on a CPU a batch costs little more than a single line.
    while todo := sorted((l for l in lines if wants(l)), key=lambda l: (len(book[l["id"]]["cands"]), len(l["text"]))):
        first = len(book[todo[0]["id"]]["cands"])
        batch, jobs = [l for l in todo if len(book[l["id"]]["cands"]) == first][:a.batch], []
        for line in batch:
            lid = line["id"]; t = len(book[lid]["cands"]); st = STRETCH.get(lid); direct = (not st) or t % 2 == 0
            text = (st[0] if st else (WEED_ALT.get(lid, line["text"]) if t % 2 else line["text"])) if direct else st[2]
            jobs.append((line, t, 1000 * (t + 1) + sum(map(ord, lid)) % 997, st, direct, text, st[4] if st else weed_expect(line)))
        seed0 = jobs[0][2]; torch.manual_seed(seed0); np.random.seed(seed0)
        w, sr = tts.generate_voice_clone(text=[j[5] for j in jobs], language=["English"] * len(jobs), voice_clone_prompt=vp * len(jobs),
                                         max_new_tokens=int(12.5 * (max(j[6] for j in jobs) * 1.4 * 2.2 + 1.5)))
        for raw, (line, t, seed, st, direct, text, edur) in zip(w, jobs):
            lid = line["id"]; cfgb = WEED[line["scream"]]; res = book[lid]; res_path = WCAND / f"{lid}.json"
            check_text = st[1] if st else line["text"]
            if re.search(r"back(ing)? up", line["text"], re.I):      # undoctored take, for drawl.py
                (BUILD / "raw_backup").mkdir(exist_ok=True); np.save(BUILD / "raw_backup" / f"{lid}.{seed}.npy", np.asarray(raw, np.float32))
            y = process_weed(raw, sr, cfgb, (1.0 if direct else st[3]) if st else None)
            dur = len(y) / SR
            y16 = resample(y / (np.max(np.abs(y)) + 1e-9) * 0.9, SR, 16000)
            segs, _ = asr.transcribe(y16, language="en", beam_size=1)
            heard = " ".join(s.text for s in segs).strip()
            m = match_score(check_text, heard)
            try:
                sim = float(np.dot(emb(y), ref_emb))
            except Exception:
                sim = 0.0
            mt = weed_metrics(y, SR, check_text)
            ratio = dur / edur
            ok = bool(m >= 0.8 and (ratio >= (0.9 if st else 0.45)) and ratio <= (2.6 if st else 1.9)
                      and mt["gap"] <= 0.5 and sim >= (a.sim_min if dur >= 1.0 else 0.45))  # embeddings are unreliable under 1 s
            excite = (min(mt["rng"], 24) / 24 + min(mt["syl_s"], 5.5) / 5.5 + min(max(mt["hi_lo"] + 4, 0), 8) / 8
                      - 2 * abs(np.log(mt["f0med"] / cfgb["f0"])))
            score = 2 * m + excite + 3 * sim + (min(ratio, 1.6) if st else 0)
            wpath = WCAND / f"{lid}.{t}.wav"
            write_wav(wpath, y, SR)
            res["cands"].append(dict(seed=seed, wav=str(wpath), match=round(m, 3), dur=round(dur, 2), sim=round(sim, 3),
                                     ok=ok, score=round(float(score), 3), heard=heard, direct=bool(direct), **mt))
            print(lid, t, f"match={m:.2f} sim={sim:.2f} dur={dur:.2f}/{edur:.2f} f0={mt['f0med']} rng={mt['rng']} syl/s={mt['syl_s']} "
                  f"ok={ok} score={score:.2f} heard={heard!r}", flush=True)
            json.dump(res, open(res_path, "w"), indent=1)


def cmd_rescore(a):
    """Re-evaluate stored weed candidates (match/ok) after changing the checker; no synthesis."""
    for line in [l for l in load_lines() if l["who"] == "weed"]:
        lid = line["id"]; st = STRETCH.get(lid)
        path = WCAND / f"{lid}.json"; res = json.load(open(path))
        edur = st[4] if st else weed_expect(line)
        for c in res["cands"]:
            m = match_score(st[1] if st else line["text"], c["heard"]); r = c["dur"] / edur
            c["match"] = round(m, 3)
            c["ok"] = bool(m >= 0.8 and r >= (0.9 if st else 0.45) and r <= (2.6 if st else 1.9) and c["gap"] <= 0.5
                           and c["sim"] >= (a.sim_min if c["dur"] >= 1.0 else 0.45))
        json.dump(res, open(path, "w"), indent=1)


def pick_weed(lid):
    held = BUILD / "cand_drawl" / f"{lid}.json"      # drawn-out "back up" takes, see drawl.py
    res = json.load(open(held)) if held.exists() else {"cands": []}
    if not any(c["ok"] for c in res["cands"]):
        res = json.load(open(WCAND / f"{lid}.json"))
    pool = [c for c in res["cands"] if c["ok"]] or res["cands"]
    return max(pool, key=lambda c: (c["ok"], c["score"] if c["ok"] else c["match"]))


def cmd_finalize(a):
    import pyloudnorm as pyln
    OUT.mkdir(parents=True, exist_ok=True)
    manifest, report = {}, {}
    old_manifest = json.load(open(OUT / "manifest.json")) if (OUT / "manifest.json").exists() else {}
    if (BUILD / "report.json").exists():
        report = json.load(open(BUILD / "report.json"))
    for line in load_lines():
        lid, who = line["id"], line["who"]
        only = getattr(a, "only", None)
        if only and lid not in (([p.stem for p in (BUILD / "cand_drawl").glob("*.json")]) if only == "drawl" else only.split(",")):
            if lid in old_manifest: manifest[lid] = old_manifest[lid]
            continue
        if who != "weed" and not a.all and not only:      # dana/earl mp3s are left byte-identical unless named
            if lid in old_manifest: manifest[lid] = old_manifest[lid]
            continue
        c = pick_weed(lid) if who == "weed" else json.load(open(CAND / f"{lid}.json"))
        x, _ = read_wav(c["wav"])
        target = -14.0 if who == "weed" else -18.0
        meter = pyln.Meter(SR)
        out = OUT / f"{lid}.mp3"
        gain_db = None
        for limit in (0.84, 0.80, 0.75):
            xm = np.concatenate([x, np.zeros(int(SR * 0.5), np.float32)])  # >=0.4 s for the meter
            l0 = meter.integrated_loudness(xm)
            g = target - l0
            for _ in range(3):  # gain -> limiter -> re-measure
                y = x * 10 ** (g / 20)
                y = ff_filter(y.astype(np.float32), SR, f"alimiter=limit={limit}:attack=2:release=25:level=disabled")
                l1 = meter.integrated_loudness(np.concatenate([y, np.zeros(int(SR * 0.5), np.float32)]))
                if abs(l1 - target) < 0.25:
                    break
                g += target - l1
            tmp = Path(tempfile.mkdtemp()) / "n.wav"
            write_wav(tmp, y.astype(np.float32), SR)
            ffmpeg(["-i", str(tmp), "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k", str(out)])
            tp = true_peak(out)
            if tp <= -1.0:
                break
        z, _ = read_wav(out)
        manifest[lid] = {"who": who, "dur": round(len(z) / SR, 3)}
        report[lid] = dict(c, final_lufs=round(float(meter.integrated_loudness(np.concatenate([z, np.zeros(int(SR*.5), np.float32)]))), 1), true_peak=round(tp, 2))
        print(lid, manifest[lid]["dur"], report[lid]["final_lufs"], tp, "ok" if c["ok"] else "WEAK")
    json.dump(manifest, open(OUT / "manifest.json", "w"), indent=1)
    json.dump(report, open(BUILD / "report.json", "w"), indent=1)
    weak = [k for k, v in report.items() if not v["ok"]]
    print("passed", len(report) - len(weak), "/", len(report), "weak:", weak)


def true_peak(path):
    r = subprocess.run(["ffmpeg", "-nostdin", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True)
    m = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", r.stderr)
    return float(m[-1]) if m else 0.0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("refs").set_defaults(f=cmd_refs)
    s = sp.add_parser("synth"); s.set_defaults(f=cmd_synth)
    s.add_argument("--shard", default="0/1"); s.add_argument("--threads", type=int, default=6)
    s.add_argument("--soft", action="store_true"); s.add_argument("--only", default=""); s.add_argument("--redo", action="store_true")
    w = sp.add_parser("weed"); w.set_defaults(f=cmd_weed)
    w.add_argument("--threads", type=int, default=9); w.add_argument("--seeds", type=int, default=2)
    w.add_argument("--max-seeds", type=int, default=6); w.add_argument("--batch", type=int, default=8); w.add_argument("--sim-min", type=float, default=0.65)
    w.add_argument("--asr", default="base"); w.add_argument("--only", default=""); w.add_argument("--redo", action="store_true")
    rr = sp.add_parser("rescore"); rr.set_defaults(f=cmd_rescore); rr.add_argument("--sim-min", type=float, default=0.65)
    sp.add_parser("design-weed").set_defaults(f=cmd_design_weed)
    f = sp.add_parser("finalize"); f.set_defaults(f=cmd_finalize); f.add_argument("--all", action="store_true"); f.add_argument("--only", default="", help="ids, or \"drawl\" for every held back-up line")
    a = ap.parse_args()
    a.f(a)
