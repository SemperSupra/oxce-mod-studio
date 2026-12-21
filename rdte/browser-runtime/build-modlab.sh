#!/usr/bin/env bash
set -euo pipefail
adapter=$(cd "$(dirname "$0")" && pwd)
work=${1:?ABI working directory};work=$(cd "$work" && pwd)
overlay=${2:?exact published six-file overlay directory};overlay=$(cd "$overlay" && pwd)
source "$work/emsdk/emsdk_env.sh"
src="$work/source/engine-modlab";out="$work/dist/modlab";evidence="$work/evidence/modlab"
mkdir -p "$src" "$out" "$evidence"
# Start from the untouched pinned archive, never from a previously adapted tree.
tar -xzf "$work/source/engine.tar.gz" --strip-components=1 -C "$src"
python3 "$adapter/overlay-modlab.py" "$overlay" "$src" "$evidence"
python3 "$adapter/adapt-charconv.py" "$src" "$evidence"
python3 "$adapter/adapt-engine.py" "$src" "$evidence" modlab
python3 "$adapter/adapt-modlab-text.py" "$src" "$evidence"
emcmake cmake -S "$src" -B "$work/build-modlab" -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS_RELEASE='-O2 -DNDEBUG' -DCMAKE_CXX_FLAGS_RELEASE='-O2 -DNDEBUG' -DBUILD_PACKAGE=OFF -DDEV_BUILD=OFF -DOXCE_DEPS="$work/deps" -DOPENXCOM_VERSION_GIT='-wasm-modlab-668880bb'
cmake --build "$work/build-modlab" --parallel 3
cp "$work/build-modlab/bin/openxcom.mjs" "$work/build-modlab/bin/openxcom.wasm" "$out/"
cp -a "$work/dist/stock/data" "$work/dist/stock/licenses" "$out/"
cp "$evidence/modlab-overlay.json" "$out/"
mkdir -p "$work/modlab-corresponding-source/adapter"
cp "$adapter/"*.py "$adapter/"*.sh "$adapter/"*.cpp "$adapter/"*.html "$adapter/"*.mjs "$adapter/"*.json "$adapter/"*.yml "$adapter/README.md" "$work/modlab-corresponding-source/adapter/"
cp -a "$adapter/fixtures" "$work/modlab-corresponding-source/adapter/"
cp -a "$work/source" "$work/modlab-corresponding-source/"
cp "$evidence/modlab-overlay.json" "$work/modlab-corresponding-source/"
cp -a "$work/emsdk/upstream/emscripten/cache/ports" "$work/modlab-corresponding-source/emscripten-ports"
tar -czf "$out/corresponding-source.tar.gz" -C "$work/modlab-corresponding-source" .
python3 "$adapter/package-engine.py" "$out" "$evidence" modlab
