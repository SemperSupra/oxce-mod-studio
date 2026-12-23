#!/usr/bin/env python3
"""Instrument an already-adapted public SDL12 source and add an opt-in browser lifecycle hypothesis."""
import hashlib
import json
import re
import sys
from pathlib import Path
src=Path(sys.argv[1]); receipt=Path(sys.argv[2])
before=src.read_text()
def replace_once(s, old, new):
    assert s.count(old)==1, repr(old)
    return s.replace(old,new,1)
a=before.index('\nEndVidModeCreate(void)\n{')
b=before.index('\n/* Essentially the same as SDL_CreateRGBSurface',a)
c=before.index('\nSetVideoModeImpl(',b)
d=before.index('\n/* SDL_SetRefreshRate',c)
def trace(label, indent='    '):
    return indent+'fprintf(stderr, "OXCE_SDL_STEP '+label+'\\n"); fflush(stderr);\n'
def mark_calls(s, names):
    # Only complete single-line SDL20 statements or assignments, not if clauses.
    result=[]
    for line in s.splitlines(keepends=True):
        m=re.match(r'(\s*)(?:(?:\w+(?:->\w+)*)(?:\s*\*\w+)?\s*=\s*)?SDL20_('+'|'.join(names)+r')\([^\n]*\);(?:\s*/\*[^\n]*\*/)?\s*$',line)
        if m:
            indent,name=m.group(1),m.group(2)
            result += [trace('before '+name,indent),line,trace('after '+name,indent)]
        else:
            result.append(line)
    return ''.join(result)
end=before[a:b]
end=replace_once(end,'    QueuedOverlayItem *overlay;\n','    QueuedOverlayItem *overlay;\n'+trace('teardown begin'))
end=mark_calls(end,['DestroyTexture','DestroyRenderer','DestroyMutex','GL_MakeCurrent','GL_DeleteContext','DestroyWindow','FreePalette','FreeSurface','free'])
end=replace_once(end,'    return NULL;\n',trace('teardown end')+'    return NULL;\n')
mode=before[c:d]
mode=replace_once(mode,'    SDL_bool force_display_mode = SDL_FALSE;\n','    SDL_bool force_display_mode = SDL_FALSE;\n    SDL_bool browser_reuse_indexed = SDL_FALSE;\n'+trace('mode begin'))
# Only the explicit browser, indexed, software, ordinary-window mode subset.
mode=replace_once(mode,'    appfmt = BPPToPixelFormat(bpp);\n', '''    appfmt = BPPToPixelFormat(bpp);
#if defined(__EMSCRIPTEN__) && OXCE_WEB_REUSE_INDEXED
    if (bpp == 8 && VideoWindow20 && VideoRenderer20 && VideoSurface12->surface20 &&
        VideoSurface12->format && VideoSurface12->format->BitsPerPixel == 8 &&
        !(flags12 & (SDL12_OPENGL | SDL12_FULLSCREEN | SDL12_RESIZABLE | SDL12_NOFRAME)) &&
        !(VideoSurface12->flags & (SDL12_OPENGL | SDL12_FULLSCREEN | SDL12_RESIZABLE | SDL12_NOFRAME)) &&
        !(SDL20_GetWindowFlags(VideoWindow20) & (SDL_WINDOW_FULLSCREEN | SDL_WINDOW_RESIZABLE | SDL_WINDOW_BORDERLESS)) &&
        !SDL12COMPAT_getenv_unsafe("SDL_WINDOWID") && DesiredRefreshRate == CurrentRefreshRate) {
        browser_reuse_indexed = SDL_TRUE;
    }
#endif
''')
mode=replace_once(mode,'        if (recreate_window) {\n','        if (recreate_window && !browser_reuse_indexed) {\n')
mode=replace_once(mode,'    } else {  /* resize it */\n','''    } else if (browser_reuse_indexed) {
        /* Keep the browser's existing canvas/renderer context. Size-dependent
         * resources must be discarded before setting a new logical size. */
        fprintf(stderr, "OXCE_SDL_STEP candidate retained browser renderer\\n"); fflush(stderr);
        if (VideoTexture20) {
            SDL20_DestroyTexture(VideoTexture20);
            VideoTexture20 = NULL;
        }
        if (VideoConvertSurface20) {
            SDL20_FreeSurface(VideoConvertSurface20);
            VideoConvertSurface20 = NULL;
        }
        SDL20_SetWindowSize(VideoWindow20, scaled_width, scaled_height);
    } else {  /* resize it */
''')
mode=mark_calls(mode,['CreateWindow','SetWindowSize','SetWindowFullscreen','SetWindowBordered','SetWindowResizable','DestroyTexture','FreeSurface','free','CreateRenderer','RenderSetLogicalSize','RenderClear','RenderPresent','CreateTexture','UnlockTexture','calloc','SetPaletteColors','RaiseWindow'])
for old,label in [('        CreateVideoSurface(appfmt);\n','CreateVideoSurface'),('    SDL_SetClipRect(VideoSurface12, NULL);\n','SetClipRect'),('        LockVideoRenderer();\n','LockVideoRenderer'),('        UnlockVideoRenderer();\n','UnlockVideoRenderer'),('    SDL_PumpEvents();  /* run this once at startup. */\n','PumpEvents')]:
    indent=old[:len(old)-len(old.lstrip())]
    mode=replace_once(mode,old,trace('before '+label,indent)+old+trace('after '+label,indent))
mode=replace_once(mode,'    return VideoSurface12;\n',trace('mode end')+'    return VideoSurface12;\n')
text=before[:a]+end+before[b:c]+mode+before[d:]
text=replace_once(text,'#include "sdl12-prefix.h"\n','#include "sdl12-prefix.h"\n#include <stdio.h>\n#ifndef OXCE_WEB_REUSE_INDEXED\n#define OXCE_WEB_REUSE_INDEXED 0\n#endif\n')
src.write_text(text)
receipt.write_text(json.dumps({'baseAdaptedSHA256':hashlib.sha256(before.encode()).hexdigest(),'instrumentedSHA256':hashlib.sha256(text.encode()).hexdigest(),'controlMacro':0,'candidateMacro':1,'scope':'Same indexed non-GL ordinary window only; retain browser renderer and rebuild streaming texture/conversion surface. Synthetic qualification; not shipping adapter.'},indent=2)+'\n')
