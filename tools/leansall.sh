#!/bin/bash
# leansall.sh: every part of leans.mjs at once, for speed.
cd "$(dirname "$0")/.."; [ -f tools/local.env ] && . tools/local.env; L=$(mktemp -d)
for k in wind truck standing heap house; do LIMIT=$k timeout 200 ${WORK:?}/gpu-run2.sh tools/leans.mjs "$@" > $L/$k 2>&1 & done; wait
grep -h "^ok  \|^BAD\|rror" $L/*; ! grep -lq "^FAILED\|rror" $L/* 
