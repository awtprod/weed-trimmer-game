#!/bin/bash
# shoot.sh <prefix>: all beauty stills, three browsers at once, tiled into one sheet
cd "$(dirname "$0")/.."; G=/path/to/work
for s in street,house,farm road,field tree,storm,night; do timeout 110 $G/gpu-run.sh tools/beauty.mjs $1 $s 2>&1 | grep -v useProgram | sort -u & done; wait
[ -n "$ERR" ] && exit 1; cd tools/shots; $G/game-art/src/tile.sh $G/game-art/out/$1.jpg 2 $1-{street,house,farm,road,tree,storm,night,field}.png
