#!/usr/bin/env bash
# Builds src/engine/echolalia.wasm from the C++ here. Needs Emscripten (this exact version, so that
# the same source always gives the same file: CI rebuilds it and compares):
#   git clone https://github.com/emscripten-core/emsdk && cd emsdk
#   ./emsdk install 4.0.15 && ./emsdk activate 4.0.15 && source ./emsdk_env.sh
set -euo pipefail
cd "$(dirname "$0")"
WANT=4.0.15
command -v em++ >/dev/null || { echo "em++ not found: see the top of engine/build-wasm.sh" >&2; exit 1; }
em++ --version | grep -qF " $WANT " || { echo "needs Emscripten $WANT" >&2; exit 1; }
OUT="${1:-../src/engine/echolalia.wasm}"
em++ -std=c++17 -O3 -flto -ffp-contract=off -fno-exceptions -fno-rtti -DNDEBUG -Wall -Wextra -Werror \
  src/*.cpp wasm/api.cpp -o "$OUT" \
  -sSTANDALONE_WASM --no-entry -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=256KB -sFILESYSTEM=0
echo "$(wc -c < "$OUT") bytes: $OUT"
