#!/usr/bin/env bash
# Build kernel + data (if absent) and run the full acceptance suite.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f app/native/libretrieval.so ]; then
  bash build.sh
fi
if [ ! -f data/manifest.json ]; then
  python3 -m app.data_gen
fi

exec python3 -m app.acceptance "$@"
