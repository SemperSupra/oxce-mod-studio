#!/usr/bin/env python3
"""Align one historical SDL_mixer declaration with the pinned Vorbis API."""
import hashlib,json,sys
from pathlib import Path
root=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]).resolve()
p=root/'mixer/dynamic_ogg.h';before=p.read_bytes()
blob=hashlib.sha1(b'blob '+str(len(before)).encode()+b'\0'+before).hexdigest()
assert blob=='822458d49e5e807a39a1bce50ad41830365e0274'
anchor='int (*ov_open_callbacks)(void *datasource, OggVorbis_File *vf, char *initial, long ibytes, ov_callbacks callbacks);'
text=before.decode();assert text.count(anchor)==1
text=text.replace(anchor,anchor.replace('char *initial','const char *initial'),1)
text='/* Altered declaration: modern Vorbis ov_open_callbacks takes const initial bytes. */\n'+text
p.write_text(text)
receipt={'upstream':'libsdl-org/SDL_mixer@1a14d94ed4271e45435ecb5512d61792e1a42932','path':'dynamic_ogg.h','upstreamGitBlob':blob,
 'beforeSha256':hashlib.sha256(before).hexdigest(),'afterSha256':hashlib.sha256(text.encode()).hexdigest(),
 'scope':'const-correct Vorbis callback declaration; unchanged mixer/decoder bodies'}
(out/'native-library-adapter.json').write_text(json.dumps(receipt,indent=2)+'\n')
