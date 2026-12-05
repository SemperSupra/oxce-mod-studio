#!/usr/bin/env python3
"""Select the pinned libc++ floating writer without changing numeric algorithms."""
import hashlib,json,sys
from pathlib import Path
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]).resolve()
path='libs/rapidyaml/c4/charconv.hpp';p=root/path;b=p.read_bytes()
blob=hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
assert blob=='41a513bad04eaa2c5728b3dc3506c8a22396d703',(path,blob)
text=b.decode();anchor='\n\n#if !C4CORE_HAVE_STD_FROMCHARS\n#include <cstdio>'
assert text.count(anchor)==1
change='''

// Altered platform feature detection: pinned Emscripten libc++ implements
// floating to_chars but deliberately omits the broader __cpp_lib_to_chars
// macro. Keep c4's existing shortest-roundtrip writer and fast_float reader.
#if defined(__EMSCRIPTEN__) && (C4_CPP >= 17) && defined(_LIBCPP_VERSION) \\
    && defined(_LIBCPP_AVAILABILITY_HAS_TO_CHARS_FLOATING_POINT) \\
    && _LIBCPP_AVAILABILITY_HAS_TO_CHARS_FLOATING_POINT
#   undef C4CORE_HAVE_STD_TOCHARS
#   define C4CORE_HAVE_STD_TOCHARS 1
#endif
'''
text=text.replace(anchor,change+anchor,1);p.write_text(text)
out.mkdir(parents=True,exist_ok=True)
receipt={'path':path,'upstreamGitBlob':blob,'beforeSha256':hashlib.sha256(b).hexdigest(),
 'afterSha256':hashlib.sha256(text.encode()).hexdigest(),'emscripten':'4.0.10',
 'scope':'Emscripten/libc++ feature detection only; existing std::to_chars writer and fast_float reader bodies unchanged'}
(out/'charconv-platform-adapter.json').write_text(json.dumps(receipt,indent=2)+'\n')
