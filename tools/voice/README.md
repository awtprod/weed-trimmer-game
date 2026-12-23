# Voice lines

Local CPU TTS, no real person's voice used anywhere.

- **weed** (the storm chaser): Qwen3-TTS (Apache-2.0). Identity = an original synthetic voice designed from a text
  prompt with `Qwen3-TTS-12Hz-1.7B-VoiceDesign` (`weed_ref.wav`, prompt + seed in `generate.py`), cloned per line with
  `Qwen3-TTS-12Hz-1.7B-Base`, then DSP (WORLD F0 widening + phrase-end cracks, tempo-up, compression, saturation,
  2.8 kHz presence, cabin slap). Per line: 2+ seeds, each checked by Whisper transcript, duration, longest gap,
  speaker-similarity (resemblyzer) to the reference, plus F0/rate/brightness metrics; best "excited but intelligible" take wins.
- **dana / earl** (radio): Chatterbox (MIT) conditioned on synthetic Kokoro references. Unchanged; `finalize` leaves their mp3s alone.

    export VOICE_BUILD=/path/to/voice-build
    # weed (needs venv2: py3.11, qwen-tts pyworld praat-parselmouth resemblyzer faster-whisper pyloudnorm "setuptools<81"; torch CPU ok)
    $VOICE_BUILD/venv2/bin/python tools/voice/generate.py weed --seeds 2          # -> $VOICE_BUILD/cand_qwen/<id>.json + wavs
    $VOICE_BUILD/venv2/bin/python tools/voice/generate.py weed --seeds 4 --only id1,id2 --redo   # redo stubborn ids
    $VOICE_BUILD/venv2/bin/python tools/voice/generate.py finalize                # weed mp3s + manifest.json
    tools/voice/touchup.sh   # straight after a full finalize, once: hurries and lifts four slow takes
    $VOICE_BUILD/venv2/bin/python tools/voice/drawl.py                            # holds the vowels of every "back up" (HOLD has the lengths)
    $VOICE_BUILD/venv2/bin/python tools/voice/generate.py finalize --only drawl   # writes just those lines
    # dana/earl only if ever needed (old venv: torch==2.6.0 chatterbox-tts faster-whisper kokoro pyloudnorm scipy):
    $VOICE_BUILD/venv/bin/python tools/voice/generate.py refs
    $VOICE_BUILD/venv/bin/python tools/voice/generate.py synth --shard 0/1 --threads 5
    $VOICE_BUILD/venv/bin/python tools/voice/generate.py finalize --all

Speed on 10 CPU threads: ~5 s compute per 1 s of audio (fp32; bf16 is ~5x slower on CPU). Lines of about the same length are spoken in batches
(`--batch 8`), which is roughly three times quicker than one at a time; a process needs about 11 GB, so run one at a time if anything else is busy: two at once, next to browser tests and other sessions, went over the shared memory limit once.
`--seeds` is the number of takes per line; failed takes are always retried up to `--max-seeds`.
`weed --seeds N` raises the seed count per line (existing candidates are kept). `design-weed` regenerates a new identity
clip (it will differ; audition before replacing `weed_ref.wav`, and then regenerate every weed line).
Needs ffmpeg with rubberband. Output: mono 44.1 kHz 96k mp3, ~-14 LUFS (weed), true peak <= -1 dB, 30 ms pads.
Tuning knobs: `WEED` (tempo, F0 spread, lift, crack, drive, presence per scream level) and `STRETCH` (drawn-out yells).
