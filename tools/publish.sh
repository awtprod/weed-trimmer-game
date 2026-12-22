#!/bin/bash
# Builds and puts the game on the private tailnet address. Old hashed bundles are replaced.
set -euo pipefail
cd "$(dirname "$0")/.."
D=/path/to/work/.serve/back-up-game
npm run build --silent
mkdir -p "$D"
rsync -a --delete --exclude=/itch dist/ "$D/"
echo "published $(ls dist/assets/index-*.js | xargs -n1 basename) to https://example.com/"
