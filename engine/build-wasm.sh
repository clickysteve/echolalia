#!/usr/bin/env bash
# Builds src/engine/echolalia.wasm from the C++ here. The result is committed: the website and the
# tests need no C++ tools. Needs Emscripten, this version:
#   git clone https://github.com/emscripten-core/emsdk && cd emsdk
#   ./emsdk install 4.0.15 && ./emsdk activate 4.0.15 && source ./emsdk_env.sh
set -euo pipefail
cd "$(dirname "$0")"
WANT=4.0.15
command -v em++ >/dev/null || { echo "em++ not found: see the top of engine/build-wasm.sh" >&2; exit 1; }
em++ --version | grep -qF " $WANT " || { echo "needs Emscripten $WANT" >&2; exit 1; }
OUT="${1:-../src/engine/echolalia.wasm}"
OBJ="$(mktemp -d)"
trap 'rm -rf "$OBJ"' EXIT
FLAGS=(-std=c++17 -O3 -flto -ffp-contract=off -fno-exceptions -fno-rtti -DNDEBUG -Wall -Wextra -Werror)
# (in the order of their names, so that the result is always the same)
printf '%s\n' src/*.cpp wasm/api.cpp | OBJ="$OBJ" xargs -P 4 -I{} sh -c 'em++ "$@" -c "$0" -o "$OBJ/$(basename "$0" .cpp).o"' {} "${FLAGS[@]}"
em++ "${FLAGS[@]}" "$OBJ"/*.o -o "$OUT" \
  -sSTANDALONE_WASM --no-entry -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=256KB -sFILESYSTEM=0
# test/engine.test.ts compares this with the sources, so that nobody forgets to run this script
node source-hash.mjs > "$OUT.source"
echo "$(wc -c < "$OUT") bytes: $OUT"
