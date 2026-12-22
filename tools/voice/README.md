# Voice lines

Local CPU TTS: Chatterbox (MIT) conditioned on synthetic Kokoro reference voices; Whisper transcript check.

    export VOICE_BUILD=/path/to/work/voice-build   # venv (py3.11), HF cache, refs, candidates
    $VOICE_BUILD/venv/bin/python tools/voice/generate.py refs
    for i in 0 1 2 3; do $VOICE_BUILD/venv/bin/python tools/voice/generate.py synth --shard $i/4 --threads 5 & done; wait
    $VOICE_BUILD/venv/bin/python tools/voice/generate.py finalize   # -> public/audio/vo/*.mp3 + manifest.json

Retry stubborn ids: `synth --soft --redo --only id1,id2`. Packages: torch==2.6.0 chatterbox-tts faster-whisper kokoro pyloudnorm scipy soundfile "setuptools<81" pip; needs ffmpeg with rubberband.
