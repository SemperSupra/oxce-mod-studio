#!/usr/bin/env python3
"""Keep the upstream SDL1 ABI/conversion code; adapt only static symbol binding.

SDL12 public symbols are namespaced because the same wasm links actual SDL2.
SDL20 imports bind to unmodified SDL2 symbols instead of host dlopen/dlsym.
"""
import hashlib,json,re,sys
from pathlib import Path
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]).resolve();out.mkdir(parents=True,exist_ok=True)
source=root/'src/SDL12_compat.c';syms=root/'src/SDL20_syms.h'
before=source.read_text();symbols=syms.read_text()
names=set(re.findall(r'DECLSPEC12[\s\S]{0,150}?SDLCALL\s+(SDL_[A-Za-z0-9_]+)\s*\(',before))
names.update('SDL_'+n for n in re.findall(r'SDL20_SYM_PASSTHROUGH\s*\(\s*[^,]+,\s*(\w+),',symbols))
# Upstream defines these twelve RWops exports through token-pasting macros.
names.update('SDL_'+operation+endian+str(bits) for operation in ('Read','Write') for endian in ('LE','BE') for bits in (16,32,64))
# The stock engine implements these SDL2-shaped helpers over SDL1 RWops.
# Their names must not collide with actual SDL2 exports in the same wasm.
names.update(('SDL_ReadU8','SDL_RWsize','SDL_LoadFile_RW'))
assert len(names)>200
prefix='/* Static SDL1-to-SDL2 browser adapter; generated from upstream exports. */\n#pragma once\n'
prefix+=''.join('#define '+n+' OXCE12_'+n[4:]+'\n' for n in sorted(names))
(out/'sdl12-prefix.h').write_text(prefix)
# The public SDL1 headers deliberately map libc helpers to libc macros. Keep
# those header choices for clients; only the compat implementation must rename
# every exported symbol. This avoids replacing/redefining existing libc macros.
stdinc=(root/'include/SDL/SDL_stdinc.h').read_text()
libc_macros=set(re.findall(r'^\s*#\s*define\s+(SDL_\w+)',stdinc,re.M))
client_names=names-libc_macros
client_prefix='/* SDL1 client namespace; upstream libc macros are retained. */\n#pragma once\n'
client_prefix+=''.join('#define '+n+' OXCE12_'+n[4:]+'\n' for n in sorted(client_names))
(out/'sdl12-client-prefix.h').write_text(client_prefix)
anchor='#define DECLSPEC12 DECLSPEC FORCEALIGNATTR\n'
assert before.count(anchor)==1
text=before.replace(anchor,anchor+'\n#include "sdl12-prefix.h"\n',1)
anchor='static char loaderror[256];\n#if defined(_WIN32)'
assert text.count(anchor)==1
adapter=r'''static char loaderror[256];
#if defined(__EMSCRIPTEN__)
/* Altered static platform binding for the OXCE browser target. */
#define SDL20_SYM(rc,fn,params,args,ret) extern rc SDLCALL OXCE_NATIVE_##fn params __asm__("SDL_" #fn);
#include "SDL20_syms.h"
static void *OXCE_LookupNativeSDL2(const char *name) {
    #define SDL20_SYM(rc,fn,params,args,ret) if (strcmp(name, "SDL_" #fn) == 0) return (void *)OXCE_NATIVE_##fn;
    #include "SDL20_syms.h"
    return NULL;
}
#define SDL20_LIBNAME "statically-linked SDL2"
#define SDL20_REQUIRED_VER SDL_VERSIONNUM(2,0,7)
static int Loaded_SDL20 = 0;
#define LoadSDL20Library() (Loaded_SDL20 = 1)
#define LookupSDL20Sym(sym) OXCE_LookupNativeSDL2(sym)
#define CloseSDL20Library() { Loaded_SDL20 = 0; }
#elif defined(_WIN32)'''
text=text.replace(anchor,adapter,1)
anchor='#include "sdl12-prefix.h"'
assert text.count(anchor)==1
text=text.replace(anchor,anchor+'\n#ifdef __EMSCRIPTEN__\n#include <emscripten.h>\n#endif',1)
anchor='    KeyRepeatInterval = (Uint32) interval;\n    return 0;'
assert text.count(anchor)==1
text=text.replace(anchor,'''    KeyRepeatInterval = (Uint32) interval;
#ifdef __EMSCRIPTEN__
    /* A platform hint only. SDL has no widget identity or text value. */
    {
        static unsigned int serial = 0;
        if (delay > 0) ++serial;
        EM_ASM({
            if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oxce-sdl-text-focus', {
                detail: { focused: $0 > 0, serial: $1 }
            }));
        }, delay, serial);
    }
#endif
    return 0;''',1)
source.write_text(text)
receipt={'upstream':'libsdl-org/sdl12-compat@e5fdbd3fe054f19ffe410275435e38ad17ac2bee',
 'upstreamSourceSha256':hashlib.sha256(before.encode()).hexdigest(),'adaptedSourceSha256':hashlib.sha256(text.encode()).hexdigest(),
 'prefixSha256':hashlib.sha256(prefix.encode()).hexdigest(),'renamedSymbols':sorted(names),
 'clientPrefixSha256':hashlib.sha256(client_prefix.encode()).hexdigest(),'clientRetainedLibcMacros':sorted(names&libc_macros),
 'scope':['export namespace','static SDL2 import resolution','browser key-repeat focus hint'],'engineGameplayChanges':False}
(out/'sdl12-adapter.json').write_text(json.dumps(receipt,indent=2)+'\n')
