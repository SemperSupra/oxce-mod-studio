#!/usr/bin/env bash
set -euo pipefail
adapter=$(cd "$(dirname "$0")" && pwd)
work=${1:?ABI working directory};work=$(cd "$work" && pwd)
# Engine flavour: 'asyncify' (the default) is the historical build, unchanged.
# 'jspi' is the second pass of the dual build: same ABI working directory,
# flavour-scoped intermediate directories, binaries staged into dist/stock
# under openxcom-jspi.* names, and no packaging of its own (package-engine.py
# runs once, after both passes, and describes both bundles in one manifest).
flavour=${OXCE_ENGINE_FLAVOUR:-asyncify}
case "$flavour" in
 asyncify) depsdir=deps;objdir=objects;builddir=build-engine;enginedir=engine;outmjs=openxcom.mjs;outwasm=openxcom.wasm;versiontag=-wasm-stock-668880bb;excflag=-fexceptions;;
 jspi) depsdir=deps-jspi;objdir=objects-jspi;builddir=build-engine-jspi;enginedir=engine-jspi;outmjs=openxcom-jspi.mjs;outwasm=openxcom-jspi.wasm;versiontag=-wasm-stock-jspi-668880bb;excflag=-fwasm-exceptions;;
 *) echo "unknown OXCE_ENGINE_FLAVOUR: $flavour" >&2;exit 2;;
esac
source "$work/emsdk/emsdk_env.sh"
fetch(){ local repo=$1 commit=$2 folder=$3;mkdir -p "$folder";curl -fL --retry 2 --connect-timeout 20 --max-time 180 "https://github.com/$repo/archive/$commit.tar.gz" -o "$folder.tar.gz";tar -xzf "$folder.tar.gz" --strip-components=1 -C "$folder"; }
fetch MeridianOXC/OpenXcom 668880bb756852f0734cfe92e438e400080a2f4d "$work/source/$enginedir"
bash "$adapter/check-save-precision.sh" "$work" "$work/source/$enginedir"
fetch libsdl-org/SDL_mixer 1a14d94ed4271e45435ecb5512d61792e1a42932 "$work/source/mixer"
fetch libsdl-org/SDL_image 220be3fd43a85921138072ed847b7e4bc5ad163e "$work/source/image"
fetch ferzkopp/SDL_gfx c99827422f775141a6bbc8668bdd730de2964be2 "$work/source/gfx"
python3 "$adapter/adapt-libraries.py" "$work/source" "$work/evidence"
deps="$work/$depsdir";mkdir -p "$deps/include/SDL" "$deps/lib" "$work/$objdir"
cp "$work/source/sdl12/include/SDL/"*.h "$deps/include/SDL/"
cp "$work/source/mixer/SDL_mixer.h" "$work/source/image/SDL_image.h" "$work/source/gfx/"*.h "$deps/include/SDL/"
cp "$work/generated/sdl12-client-prefix.h" "$deps/sdl12-prefix.h"
cp "$work/generated/libOXCE_SDL12.a" "$deps/lib/"
flags=(-O2 $excflag -I"$deps/include/SDL" -include "$deps/sdl12-prefix.h")
# The official Android recipes also compile these C files directly. The recorded
# const-correct Vorbis declaration does not change mixer or decoder function bodies.
# Codec switches are explicit; this first browser target supports WAV, Ogg and
# TiMidity MIDI (user-supplied instruments), plus the engine's own Adlib path.
mixflags=(-DWAV_MUSIC -DOGG_MUSIC -DMID_MUSIC -DUSE_TIMIDITY_MIDI -D_GNU_SOURCE=1 -sUSE_OGG=1 -sUSE_VORBIS=1 -I"$work/source/mixer" -I"$work/source/mixer/timidity")
mixobjects=()
for src in "$work/source/mixer/"*.c "$work/source/mixer/timidity/"*.c;do
 case "$src" in */playmus.c|*/playwave.c) continue;;esac
 name=${src#"$work/source/mixer/"};name=${name//\//_};obj="$work/$objdir/mixer-${name%.c}.o"
 emcc "${flags[@]}" "${mixflags[@]}" -c "$src" -o "$obj";mixobjects+=("$obj")
done
emar rcs "$deps/lib/libSDL_mixer.a" "${mixobjects[@]}"
imageflags=(-DLOAD_JPG -DLOAD_PNG -DLOAD_BMP -DLOAD_GIF -DLOAD_LBM -DLOAD_PCX -DLOAD_PNM -DLOAD_TGA -DLOAD_XCF -DLOAD_XPM -DLOAD_XV -sUSE_LIBPNG=1 -sUSE_LIBJPEG=1 -sUSE_ZLIB=1)
imageobjects=()
for src in "$work/source/image/"IMG*.c;do
 obj="$work/$objdir/image-$(basename "${src%.c}").o"
 emcc "${flags[@]}" "${imageflags[@]}" -c "$src" -o "$obj";imageobjects+=("$obj")
done
emar rcs "$deps/lib/libSDL_image.a" "${imageobjects[@]}"
gfxobjects=()
for name in SDL_framerate SDL_gfxBlitFunc SDL_gfxPrimitives SDL_imageFilter SDL_rotozoom;do
 obj="$work/$objdir/$name.o";emcc "${flags[@]}" -c "$work/source/gfx/$name.c" -o "$obj";gfxobjects+=("$obj")
done
emar rcs "$deps/lib/libSDL_gfx.a" "${gfxobjects[@]}"
if [ "${OXCE_DEPENDENCIES_ONLY:-0}" = 1 ]; then exit 0; fi
python3 "$adapter/adapt-engine.py" "$work/source/$enginedir" "$work/evidence" stock "$flavour"
emcmake cmake -S "$work/source/$enginedir" -B "$work/$builddir" -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS_RELEASE='-O2 -DNDEBUG' -DCMAKE_CXX_FLAGS_RELEASE='-O2 -DNDEBUG' -DBUILD_PACKAGE=OFF -DDEV_BUILD=OFF -DOXCE_DEPS="$deps" -DOPENXCOM_VERSION_GIT="$versiontag"
cmake --build "$work/$builddir" --parallel 3
mkdir -p "$work/dist/stock/data" "$work/dist/stock/licenses" "$work/corresponding-source/adapter"
cp "$work/$builddir/bin/openxcom.mjs" "$work/dist/stock/$outmjs"
cp "$work/$builddir/bin/openxcom.wasm" "$work/dist/stock/$outwasm"
cp -a "$work/source/$enginedir/bin/common" "$work/source/$enginedir/bin/standard" "$work/dist/stock/data/"
cp "$work/source/$enginedir/LICENSE.txt" "$work/dist/stock/licenses/OXCE.txt"
for spec in 'sdl12:LICENSE.txt' 'mixer:COPYING' 'image:COPYING' 'gfx:LICENSE';do
 folder=${spec%%:*};file=${spec#*:};cp "$work/source/$folder/$file" "$work/dist/stock/licenses/$folder.txt"
done
if [ "$flavour" = asyncify ];then
cp "$adapter/"*.py "$adapter/"*.sh "$adapter/"*.cpp "$adapter/"*.html "$adapter/"*.mjs "$adapter/"*.json "$adapter/"*.yml "$adapter/README.md" "$work/corresponding-source/adapter/"
cp -a "$adapter/fixtures" "$work/corresponding-source/adapter/"
cp -a "$work/source" "$work/corresponding-source/"
if [ -d "$work/emsdk/upstream/emscripten/cache/ports" ];then cp -a "$work/emsdk/upstream/emscripten/cache/ports" "$work/corresponding-source/emscripten-ports";fi
tar -czf "$work/dist/stock/corresponding-source.tar.gz" -C "$work/corresponding-source" .
fi
if [ "$flavour" = asyncify ] && [ "${OXCE_PACKAGE_ENGINE:-1}" = 1 ];then python3 "$adapter/package-engine.py" "$work/dist/stock" "$work/evidence";fi
