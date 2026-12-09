#!/usr/bin/env bash
# One-command launch: build native kernel, generate dataset if needed, serve.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f app/native/libretrieval.so ]; then
  bash build.sh
fi
if [ ! -f data/manifest.json ]; then
  python3 -m app.data_gen
fi

PORT="${PORT:-8080}"
HOST="${HOST:-0.0.0.0}"
exec python3 -m app.server --host "$HOST" --port "$PORT" "$@"
