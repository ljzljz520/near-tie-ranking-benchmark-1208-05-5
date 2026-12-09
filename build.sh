#!/usr/bin/env bash
# Build the native retrieval kernel (zero third-party dependencies).
set -euo pipefail
cd "$(dirname "$0")"

CC="${CC:-gcc}"
CFLAGS="${CFLAGS:--O2 -Wall -Wextra -ffp-contract=off}"

mkdir -p app/native
$CC $CFLAGS -shared -fPIC \
  -o app/native/libretrieval.so \
  app/native/engine.c \
  -lm

echo "built app/native/libretrieval.so"
