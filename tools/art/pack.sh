#!/bin/bash
# Quantises and meshopt-compresses built models into the game. pack.sh <glb dir> <gltf-transform binary>
set -euo pipefail
D="$(cd "$(dirname "$0")/../.." && pwd)/public/models"; mkdir -p "$D"
for f in "$1"/*.glb; do
  n=$(basename "$f")
  # Face shapes need finer steps than the default or a scream looks like crumpled paper.
  "$2" meshopt "$f" "$D/$n" --level high --quantize-position 16 --quantize-normal 10 --quantize-texcoord 14 >/dev/null & 
done
wait; du -ch "$D"/*.glb | sort -h
