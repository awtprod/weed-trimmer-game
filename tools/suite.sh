#!/bin/bash
# suite.sh: every play test, four at a time. Prints one verdict line each and the detail of anything odd.
cd "$(dirname "$0")/.."; [ -f tools/local.env ] && . tools/local.env; npx tsc --noEmit || exit 1
export SIZE=640x360 G=${WORK:?set WORK in tools/local.env} L=$(mktemp -d)
job(){ n=$(echo "$*" | tr ' /' '__'); timeout 280 $G/gpu-run.sh tools/$* > $L/$n.log 2>&1; c=$?
  case $1 in play.mjs) r=$(grep -o "END [^|]*| [^|]*| [A-Z][a-z]*" $L/$n.log); [ -z "$r" ] && r="NO END: $(tail -n 1 $L/$n.log | cut -c1-200)";; careless.mjs|look.mjs|hold.mjs) r="$(grep -c '^ok' $L/$n.log) ok, $(grep -c '^FAIL' $L/$n.log) failed, $(grep errors: $L/$n.log)"; grep '^FAIL' $L/$n.log;; photo.mjs|skate.mjs|felled.mjs|leans.mjs|stalls.mjs|arms.mjs) r=$(tail -n 1 $L/$n.log);; hot.mjs) r=$(tr '\n' ' ' < $L/$n.log | cut -c1-200);; ui.mjs) r=$(grep -v '"bad":\[\]' $L/$n.log | tail -n 3 | cut -c1-200);; *) r=$(grep -i "bounce\|seed" $L/$n.log | cut -c1-240 | sort -t'|' -k2 | tail -n 2);; esac
  echo "[$c] $*: $r"; grep -i "pageerror\|ERROR:" $L/$n.log | sort -u | head -3; }; export -f job
printf '%s\n' "play.mjs convoy" "play.mjs finale" "play.mjs trailer" "play.mjs shot" "careless.mjs" "play.mjs night" "play.mjs backup" "play.mjs cows" "play.mjs probes" "ui.mjs" "photo.mjs" "look.mjs" "hold.mjs look" "hold.mjs backup/road backup/cab" "hold.mjs convoy/storm/sloppy trailer/storm" "arms.mjs poses" "arms.mjs wheel run" "skate.mjs" "felled.mjs" "leans.mjs" "stalls.mjs" "hot.mjs 12 pines mulch" "crash.mjs hits" "crash.mjs soak $((RANDOM % 90))" | xargs -P 4 -I{} bash -c 'job {}'
