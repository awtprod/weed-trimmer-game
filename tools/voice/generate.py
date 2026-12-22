#!/usr/bin/env python3
"""Generate the voice lines for Weed Trimmer (parody game) fully locally on CPU.

Engine: Resemble AI Chatterbox TTS (MIT), conditioned on freely licensed
*synthetic* reference voices made with Kokoro-82M (Apache-2.0). No real person
is cloned. Quality gate: faster-whisper transcript check, up to 4 seeds/line.

Steps (see README.md):
  generate.py refs                       make the 3 synthetic reference voices
  generate.py synth --shard I/N          synth+process+check lines (run N shards in parallel)
  generate.py finalize                   normalise, encode mp3, write manifest.json
"""
import argparse, difflib, json, os, re, subprocess, sys, tempfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent.parent
OUT = PROJECT / "public" / "audio" / "vo"
BUILD = Path(os.environ.get("VOICE_BUILD", "/path/to/work/voice-build"))
REFS, CAND = BUILD / "refs", BUILD / "cand"
SR = 44100
MAX_TRIES = 4

# Reference voices: Kokoro stock voices (synthetic, Apache-2.0).
REF_VOICES = {"weed": ("am_michael", 1.1), "earl": ("am_fenrir", 0.85), "dana": ("af_nicole", 1.0)}
REF_TEXT = ("The storm is coming in from the southwest, and we need to keep moving "
            "along the road before it gets any closer to us.")

# Drawn-out yells: synthesise the short phrase, then time-stretch.
STRETCH = {"backup_05": ("Back up!", 0.45), "title_01": ("Back up!", 0.42)}
STRETCH_EXPECT = {"backup_05": 1.8, "title_01": 2.4}

# per-treatment: chatterbox exaggeration, cfg, pitch semitones, speed, saturation drive, presence dB, slap gain
WEED = {3: dict(ex=1.4, cfg=0.25, pitch=3.0, speed=1.10, drive=3.0, pres=5.0, slap=0.22),
        2: dict(ex=1.0, cfg=0.30, pitch=1.5, speed=1.04, drive=2.0, pres=3.5, slap=0.14)}
# Second-pass respellings for lines the ASR check could not hear (script text is untouched).
SOFT_TEXT = {"haz_bale": "Hay bale!", "rocket_01": "Rocket away! Go, little guy!", "lose_02": "Worth it!",
             "haz_pole": "Power pole! Pole! Pole!"}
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


def process_weed(raw, sr, cfg, stretch=None):
    x = resample(raw, sr, SR)
    if stretch:
        x = ff_filter(x, SR, f"rubberband=tempo={stretch}:pitch={2 ** (cfg['pitch'] / 12)}:formant=preserved")
    else:
        x = ff_filter(x, SR, f"rubberband=tempo={cfg['speed']}:pitch={2 ** (cfg['pitch'] / 12)}:formant=preserved")
    x = ff_filter(x, SR, "highpass=f=120,acompressor=threshold=0.04:ratio=9:attack=3:release=70:makeup=4,"
                         "acompressor=threshold=0.12:ratio=6:attack=1:release=40")
    x = tube(x / (np.max(np.abs(x)) + 1e-9), cfg["drive"])
    x = peaking(x, SR, 3000, cfg["pres"], q=0.9)
    x = peaking(x, SR, 220, -3.0, q=0.8)
    d = int(SR * 0.042)  # short cabin slap
    y = np.zeros(len(x) + d, np.float32); y[:len(x)] += x; y[d:] += x * cfg["slap"]
    y = trim_pad(y, SR, 30)
    return y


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
    s = s.replace("okay", "ok")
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
    if line["id"] in STRETCH_EXPECT:
        return STRETCH_EXPECT[line["id"]]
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
    lines = [l for k, l in enumerate(load_lines()) if k % n == i]
    if a.only:
        lines = [l for l in load_lines() if l["id"] in a.only.split(",")]
    tts = ChatterboxTTS.from_pretrained(device="cpu")
    asr = WhisperModel("base", device="cpu", compute_type="int8", cpu_threads=2)
    for line in lines:
        lid, who, sc = line["id"], line["who"], line["scream"]
        res_path = CAND / f"{lid}.json"
        if res_path.exists() and not a.redo:
            continue
        text = STRETCH[lid][0] if lid in STRETCH else (SOFT_TEXT.get(lid, line["text"]) if a.soft else line["text"])
        expect_text = line["text"] if lid not in STRETCH else text
        edur = expect_dur(line)
        best = None
        for t in range(MAX_TRIES):
            seed = (5000 if a.soft else 0) + 1000 * (t + 1) + sum(map(ord, lid)) % 997
            cfg = dict(WEED[sc] if who == "weed" else RADIO[who])
            if a.soft:
                cfg["ex"] = min(cfg["ex"], 1.1) - 0.1 * t
            elif t >= 2:
                cfg["ex"] = max(0.3, cfg["ex"] - 0.15 * (t - 1))  # calmer = more intelligible
            torch.manual_seed(seed); np.random.seed(seed)
            wav = tts.generate(text, audio_prompt_path=str(REFS / f"{who}.wav"),
                               exaggeration=cfg["ex"], cfg_weight=cfg["cfg"]).squeeze(0).numpy()
            raw_dur = len(wav) / tts.sr
            if who == "weed":
                y = process_weed(wav, tts.sr, cfg, STRETCH[lid][1] if lid in STRETCH else None)
            else:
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


def cmd_finalize(_):
    import pyloudnorm as pyln
    OUT.mkdir(parents=True, exist_ok=True)
    manifest, report = {}, {}
    for line in load_lines():
        lid, who = line["id"], line["who"]
        c = json.load(open(CAND / f"{lid}.json"))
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
    sp.add_parser("finalize").set_defaults(f=cmd_finalize)
    a = ap.parse_args()
    a.f(a)
