#!/usr/bin/env python3
"""Add a browser-only text focus observer to the ModLab build copy."""
import hashlib
import json
import sys
from pathlib import Path

root, evidence = map(Path, sys.argv[1:3])
path = root / 'src/Interface/TextEdit.cpp'
before = path.read_bytes()
blob = hashlib.sha1(b'blob ' + str(len(before)).encode() + b'\0' + before).hexdigest()
assert blob == '8d2201ed134d8e48648db4be1a117478cbc08527', blob
text = before.decode()
def replace_once(old, new):
    global text
    assert text.count(old) == 1, old
    text = text.replace(old, new, 1)
replace_once('#include "TextEdit.h"', '''#include "TextEdit.h"
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif''')
replace_once('namespace OpenXcom\n{', '''namespace OpenXcom
{
#ifdef __EMSCRIPTEN__
// Browser-only observation. The engine remains responsible for validation.
static void reportBrowserTextFocus(const TextEdit *edit, bool focused,
    size_t length, const char *value)
{
    EM_ASM({
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oxce-modlab-text-focus', {
            detail: { widget: $0, focused: !!$1, length: $2, value: UTF8ToString($3) }
        }));
    }, edit, focused, length, value);
}
#endif
''')
replace_once('\t\tInteractiveSurface::setFocus(focus);', '''\t\tInteractiveSurface::setFocus(focus);
#ifdef __EMSCRIPTEN__
        const std::string browserValue = focus ? getText() : std::string();
        reportBrowserTextFocus(this, focus, _value.length(), browserValue.c_str());
#endif''')
replace_once('TextEdit::~TextEdit()\n{', '''TextEdit::~TextEdit()
{
#ifdef __EMSCRIPTEN__
    if (_isFocused) reportBrowserTextFocus(this, false, 0, "");
#endif''')
after = text.encode()
path.write_bytes(after)
evidence.mkdir(parents=True, exist_ok=True)
(evidence / 'modlab-browser-text.json').write_text(json.dumps({
    'scope': 'ModLab browser build copy only',
    'upstreamGitBlob': blob,
    'beforeSha256': hashlib.sha256(before).hexdigest(),
    'afterSha256': hashlib.sha256(after).hexdigest(),
    'nativeBuildBehaviorChanged': False
}, indent=2) + '\n')
