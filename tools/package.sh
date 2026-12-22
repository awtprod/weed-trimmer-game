#!/bin/bash
# Builds the public upload: release/back-up-web.zip, with index.html at the top level as itch.io, Netlify and Cloudflare Pages want it.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build --silent
mkdir -p release
python3 - <<'PY'
import os, zipfile
n = size = 0
with zipfile.ZipFile('release/back-up-web.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for d, _, fs in os.walk('dist'):
        for f in sorted(fs):
            p = os.path.join(d, f); z.write(p, os.path.relpath(p, 'dist')); n += 1; size += os.path.getsize(p)
print(f'{n} files, {size/1e6:.1f} MB unpacked, {os.path.getsize("release/back-up-web.zip")/1e6:.1f} MB zipped')
PY
