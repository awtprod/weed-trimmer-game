#!/bin/bash
# Builds and puts the game where it is served from. Old hashed bundles are replaced.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f tools/local.env ] && . tools/local.env
D=${PUBLISH_DIR:?set PUBLISH_DIR in tools/local.env}
npm run build --silent
mkdir -p "$D"
rsync -a --delete --exclude=/itch dist/ "$D/"
echo "published $(ls dist/assets/index-*.js | xargs -n1 basename) to ${PUBLISH_URL:-$D}"
