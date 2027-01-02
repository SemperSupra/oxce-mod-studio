#!/usr/bin/env python3
"""Guarded Emscripten build/host adapter for the pinned, unchanged game engine."""
import hashlib,json,sys
from pathlib import Path
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]).resolve()
variant=sys.argv[3] if len(sys.argv)>3 else 'stock'
assert variant in ('stock','modlab')
flavour=sys.argv[4] if len(sys.argv)>4 else 'asyncify'
assert flavour in ('asyncify','jspi')
# The two engine flavours differ only in the exception/async model the adapter
# injects; every upstream blob guard above is flavour-independent. 'asyncify'
# reproduces the historical adapter output byte for byte.
exc='-fwasm-exceptions' if flavour=='jspi' else '-fexceptions'
asyncseg='-sJSPI=1' if flavour=='jspi' else '-sASYNCIFY=1 -sASYNCIFY_STACK_SIZE=524288'
expected={'CMakeLists.txt':'31faa5c79397e42fcc9aa5dc8ce97ee7b102e2c2',
 'src/CMakeLists.txt':'839f80345d3f082f68ca1f5fed2a19ece6871d2c',
 'src/Engine/CrossPlatform.cpp':'bea3b31f0f7e96f4ce65fa84850b21d14bd910b0'}
if variant=='modlab':expected['src/CMakeLists.txt']='919378320a188def103045936327cfdae6e72754'
receipt={'upstream':'MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d','variant':variant,'flavour':flavour,'files':[],'platformAdapterGameplayChanges':False}
for path,blob in expected.items():
 p=root/path;b=p.read_bytes();actual=hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
 assert actual==blob,(path,actual,blob)
 text=b.decode();before=text
 if path=='CMakeLists.txt':
  start=text.index('# Find OpenGL');end=text.index('# Read version number')
  native=text[start:end]
  text=text[:start]+'''# Altered build-platform binding for browser-local OXCE; native branch retained.
if(EMSCRIPTEN)
  add_definitions(-D__NO_OPENGL)
  include_directories(${CMAKE_SOURCE_DIR}/libs/rapidyaml ${OXCE_DEPS}/include/SDL)
  set(CMAKE_C_FLAGS "${CMAKE_C_FLAGS} -include ${OXCE_DEPS}/sdl12-prefix.h '''+exc+'''")
  set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -include ${OXCE_DEPS}/sdl12-prefix.h '''+exc+'''")
  set(PKG_DEPS_LDFLAGS ${OXCE_DEPS}/lib/libSDL_image.a ${OXCE_DEPS}/lib/libSDL_mixer.a ${OXCE_DEPS}/lib/libSDL_gfx.a ${OXCE_DEPS}/lib/libOXCE_SDL12.a)
else()
'''+native+'endif()\n\n'+text[end:]
 elif path=='src/CMakeLists.txt':
  anchor='add_executable ( openxcom  ${application_type} ${openxcom_src} ${openxcom_icon} )'
  assert text.count(anchor)==1
  text=text.replace(anchor,anchor+'''
if(EMSCRIPTEN)
  set_target_properties(openxcom PROPERTIES SUFFIX ".mjs")
  set_property(TARGET openxcom APPEND_STRING PROPERTY LINK_FLAGS " -O2 '''+exc+''' -sUSE_SDL=2 -sUSE_LIBPNG=1 -sUSE_LIBJPEG=1 -sUSE_ZLIB=1 -sUSE_OGG=1 -sUSE_VORBIS=1 '''+asyncseg+''' -sINITIAL_MEMORY=134217728 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=5242880 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createOpenXcom -sEXIT_RUNTIME=1 -sASSERTIONS=1")
  target_link_options(openxcom PRIVATE [=[-sEXPORTED_RUNTIME_METHODS=["FS","callMain","ENV"]]=])
endif()
''',1)
 else:
  assert text.count('#ifndef __CYGWIN__\n#include <execinfo.h>')==1
  text=text.replace('#ifndef __CYGWIN__\n#include <execinfo.h>','#if !defined(__CYGWIN__) && !defined(__EMSCRIPTEN__)\n#include <execinfo.h>',1)
  assert text.count('#elif __CYGWIN__\n')==1
  text=text.replace('#elif __CYGWIN__\n','#elif defined(__CYGWIN__) || defined(__EMSCRIPTEN__)\n',1)
  # Native dialogs and xdg-open are host facilities, unavailable in a browser.
  text=text.replace('void getErrorDialog()\n{\n#ifndef _WIN32','void getErrorDialog()\n{\n#if !defined(_WIN32) && !defined(__EMSCRIPTEN__)',1)
  text=text.replace('#elif __MOBILE__\n\treturn false;','#elif defined(__MOBILE__) || defined(__EMSCRIPTEN__)\n\treturn false;',1)
  text='// Altered platform-only Emscripten host guards; game/rules logic unchanged.\n'+text
 p.write_text(text)
 receipt['files'].append({'path':path,'upstreamGitBlob':blob,'beforeSha256':hashlib.sha256(b).hexdigest(),'afterSha256':hashlib.sha256(text.encode()).hexdigest()})
out.mkdir(parents=True,exist_ok=True);(out/('engine-platform-adapter.json' if flavour=='asyncify' else 'engine-platform-adapter-'+flavour+'.json')).write_text(json.dumps(receipt,indent=2)+'\n')
