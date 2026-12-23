#!/bin/bash
# twist.sh <prefix>: every tornado shape, tiled
cd "$(dirname "$0")/.."; [ -f tools/local.env ] && . tools/local.env; G=${WORK:?set WORK in tools/local.env}
for s in rope,cone stovepipe,drill multi,wedge; do timeout 110 $G/gpu-run.sh tools/twister.mjs $1 $s & done; wait
cd tools/shots; $G/game-art/src/tile.sh $G/game-art/out/$1.jpg 2 $1-{rope,cone,stovepipe,drill,multi,wedge}.png
