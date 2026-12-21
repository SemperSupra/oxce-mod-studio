#!/usr/bin/env python3
"""Guarded Emscripten build/host adapter for the pinned, unchanged game engine."""
import hashlib,json,sys
from pathlib import Path
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]).resolve()
variant=sys.argv[3] if len(sys.argv)>3 else 'stock'
assert variant in ('stock','modlab')
expected={'CMakeLists.txt':'31faa5c79397e42fcc9aa5dc8ce97ee7b102e2c2',
 'src/CMakeLists.txt':'839f80345d3f082f68ca1f5fed2a19ece6871d2c',
 'src/Interface/TextEdit.cpp':'8d2201ed134d8e48648db4be1a117478cbc08527',
 'src/Engine/CrossPlatform.cpp':'bea3b31f0f7e96f4ce65fa84850b21d14bd910b0'}
if variant=='modlab':expected['src/CMakeLists.txt']='919378320a188def103045936327cfdae6e72754'
receipt={'upstream':'MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d','variant':variant,'files':[],'platformAdapterGameplayChanges':False}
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
  set(CMAKE_C_FLAGS "${CMAKE_C_FLAGS} -include ${OXCE_DEPS}/sdl12-prefix.h -fexceptions")
  set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -include ${OXCE_DEPS}/sdl12-prefix.h -fexceptions")
  set(PKG_DEPS_LDFLAGS ${OXCE_DEPS}/lib/libSDL_image.a ${OXCE_DEPS}/lib/libSDL_mixer.a ${OXCE_DEPS}/lib/libSDL_gfx.a ${OXCE_DEPS}/lib/libOXCE_SDL12.a)
else()
'''+native+'endif()\n\n'+text[end:]
 elif path=='src/CMakeLists.txt':
  anchor='add_executable ( openxcom  ${application_type} ${openxcom_src} ${openxcom_icon} )'
  assert text.count(anchor)==1
  text=text.replace(anchor,anchor+'''
if(EMSCRIPTEN)
  set_target_properties(openxcom PROPERTIES SUFFIX ".mjs")
  set_property(TARGET openxcom APPEND_STRING PROPERTY LINK_FLAGS " -O2 -fexceptions -sUSE_SDL=2 -sUSE_LIBPNG=1 -sUSE_LIBJPEG=1 -sUSE_ZLIB=1 -sUSE_OGG=1 -sUSE_VORBIS=1 -sASYNCIFY=1 -sASYNCIFY_STACK_SIZE=524288 -sINITIAL_MEMORY=268435456 -sSTACK_SIZE=5242880 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createOpenXcom -sEXIT_RUNTIME=1 -sASSERTIONS=1")
  target_link_options(openxcom PRIVATE [=[-sEXPORTED_RUNTIME_METHODS=["FS","callMain","ENV"]]=])
endif()
''',1)
 elif path=='src/Interface/TextEdit.cpp':
  # Browser-only focus notification. Native builds retain their original code.
  anchor='#include "TextEdit.h"'
  assert text.count(anchor)==1
  text=text.replace(anchor,anchor+'\n#ifdef __EMSCRIPTEN__\n#include <emscripten.h>\n#endif',1)
  anchor='namespace OpenXcom\n{'
  assert text.count(anchor)==1
  text=text.replace(anchor,anchor+'''
#ifdef __EMSCRIPTEN__
static void browserTextFocus(const TextEdit *edit, bool focused, size_t length, int constraint, const char *value)
{
  EM_ASM({
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oxce-text-focus', {
      detail: { id: $0, focused: !!$1, length: $2, constraint: $3, value: UTF8ToString($4) }
    }));
  }, edit, focused, length, constraint, value);
}
#else
static int browserKeyboardMode() { return Options::keyboardMode; }
#endif
''',1)
  anchor='\t\tInteractiveSurface::setFocus(focus);'
  assert text.count(anchor)==1
  text=text.replace(anchor,anchor+'''
#ifdef __EMSCRIPTEN__
    const std::string browserValue = focus ? getText() : std::string();
    browserTextFocus(this, focus, _value.length(), (int)_textEditConstraint, browserValue.c_str());
#endif''',1)
  anchor='TextEdit::~TextEdit()\n{'
  assert text.count(anchor)==1
  text=text.replace(anchor,anchor+'''
#ifdef __EMSCRIPTEN__
  if (_isFocused) browserTextFocus(this, false, 0, 0, "");
#endif''',1)
  # The browser provides a keyboard even on touch-only hosts.
  text=text.replace('Options::keyboardMode', 'browserKeyboardMode()')
  text=text.replace('return browserKeyboardMode();', 'return Options::keyboardMode;', 1)
  text=text.replace('#ifdef __EMSCRIPTEN__\nstatic void browserTextFocus', '''#ifdef __EMSCRIPTEN__
static int browserKeyboardMode() { return KEYBOARD_ON; }
static void browserTextFocus''',1)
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
out.mkdir(parents=True,exist_ok=True);(out/'engine-platform-adapter.json').write_text(json.dumps(receipt,indent=2)+'\n')
