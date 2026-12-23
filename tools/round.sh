#!/bin/bash
# round.sh <sheet> <job>... : runs capture jobs three at a time and tiles what they saved.
# A job is "mission:seconds,seconds" or "beauty:spots" or "look:subjects" or "title".
cd "$(dirname "$0")/.."; [ -f tools/local.env ] && . tools/local.env; npx tsc --noEmit || exit 1
G=${WORK:?set WORK in tools/local.env}; export SIZE=${SIZE:-1600x900}; out=$1; shift; mark=$(mktemp)
job(){ k=${1%%:*}; v=${1#*:}
  case $k in beauty) set -- tools/beauty.mjs r "$v";; look) set -- tools/look.mjs "$v";; title) set -- tools/play.mjs title;; *) set -- tools/play.mjs "$k" --shots "$v" --secs $(( $(printf %.0f ${v##*,}) + 3 ));; esac
  timeout 110 "$G/gpu-run.sh" "$@" 2>&1 | grep -i "error" | sort -u | head -4; }
export -f job; export G; printf '%s\n' "$@" | xargs -P 3 -I{} bash -c 'job {}'
cd tools/shots; f=$(find . -name '*.png' -newer "$mark" | sort); echo $f; "$G/game-art/src/tile.sh" "$G/game-art/out/$out.jpg" 2 $f; rm "$mark"
