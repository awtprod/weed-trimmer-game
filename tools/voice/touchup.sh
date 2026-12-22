#!/bin/bash
# touchup.sh: hurries and lifts the few weed takes that came out slow or low. Run once, straight after `generate.py finalize`.
set -euo pipefail
cd "$(dirname "$0")/../.."; V=public/audio/vo; T=$(mktemp -d)
while read -r id tempo pitch; do
  ffmpeg -v error -y -i $V/$id.mp3 -af "rubberband=tempo=$tempo:pitch=$pitch:formant=preserved,loudnorm=I=-14.4:TP=-2:LRA=7,aresample=44100" -ac 1 -b:a 96k $T/$id.mp3
done <<'L'
haz_pole 1.5 1
haz_cow 1.25 1.12
left_01 1.3 1.1
boost_02 1.2 1.35
backup_05 1.05 1.35
L
cp $T/*.mp3 $V/
python3 - <<'P'
import json,subprocess
p='public/audio/vo/manifest.json'; raw=open(p).read(); m=json.loads(raw)
for k in ['haz_pole','haz_cow','left_01','boost_02','backup_05']:
    m[k]['dur']=round(float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f'public/audio/vo/{k}.mp3'],capture_output=True,text=True).stdout),3)
open(p,'w').write(json.dumps(m,indent=1 if raw[1]=='\n' else None))
P
