#!/usr/bin/env bash
set -euo pipefail
adapter=$(cd "$(dirname "$0")" && pwd)
work=${1:?new working directory};mkdir -p "$work";work=$(cd "$work" && pwd)
mkdir -p "$work/dist" "$work/evidence" "$work/source" "$work/generated"
fetch(){ local repo=$1 commit=$2 folder=$3;mkdir -p "$folder";curl -fL --retry 2 --connect-timeout 20 --max-time 180 "https://github.com/$repo/archive/$commit.tar.gz" -o "$folder.tar.gz";tar -xzf "$folder.tar.gz" --strip-components=1 -C "$folder"; }
fetch emscripten-core/emsdk 62a853cd3b3134398ce85cde8bb5cbb2ef0194cb "$work/emsdk"
(cd "$work/emsdk";./emsdk install 4.0.10;./emsdk activate 4.0.10)
source "$work/emsdk/emsdk_env.sh"
emcc --version > "$work/evidence/compiler.txt"
fetch libsdl-org/sdl12-compat e5fdbd3fe054f19ffe410275435e38ad17ac2bee "$work/source/sdl12"
python3 "$adapter/adapt-sdl12.py" "$work/source/sdl12" "$work/generated"
cp "$work/generated/sdl12-adapter.json" "$work/evidence/"
# This object contains upstream SDL1 conversion code plus the recorded static binding adapter.
emcc -O2 -sUSE_SDL=2 -I"$work/generated" -I"$work/source/sdl12/src" -c "$work/source/sdl12/src/SDL12_compat.c" -o "$work/generated/sdl12.o"
emar rcs "$work/generated/libOXCE_SDL12.a" "$work/generated/sdl12.o"
flags=(-O2 -fexceptions -sASYNCIFY=1 -sASYNCIFY_STACK_SIZE=131072 -sINITIAL_MEMORY=67108864 -sSTACK_SIZE=5242880 -sMODULARIZE=1 -sEXPORT_NAME=createOpenXcom '-sEXPORTED_RUNTIME_METHODS=["FS","callMain"]' -sEXIT_RUNTIME=1 -sASSERTIONS=1)
em++ "${flags[@]}" -sUSE_SDL=2 -I"$work/source/sdl12/include/SDL" -include "$work/generated/sdl12-client-prefix.h" "$adapter/abi-probe.cpp" "$work/generated/libOXCE_SDL12.a" -o "$work/dist/sdl12.js"
em++ "${flags[@]}" -sUSE_SDL=1 -I"$work/emsdk/upstream/emscripten/system/include/SDL" "$adapter/abi-probe.cpp" -o "$work/dist/legacy.js"
cp "$adapter/probe.html" "$work/dist/index.html"
sha256sum "$work/dist/"* > "$work/evidence/artifacts.sha256"
cp "$work/source/sdl12.tar.gz" "$work/evidence/upstream-sdl12-source.tar.gz"
printf '%s\n' "$work" > "$work/evidence/work-directory.txt"
