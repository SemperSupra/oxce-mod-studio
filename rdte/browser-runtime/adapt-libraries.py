#!/usr/bin/env python3
"""Align one historical SDL_mixer declaration with the pinned Vorbis API."""
import hashlib,json,re,sys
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
receipts=[receipt]
p=root/'image/IMG_png.c';before=p.read_bytes()
blob=hashlib.sha1(b'blob '+str(len(before)).encode()+b'\0'+before).hexdigest()
assert blob=='5f91f156c23edf7d583aeffd3bc1a9535d9b9097'
# Use the actual pinned libpng prototypes for the existing static dispatch table.
# This repairs historical const qualifiers without casts or decoder-body changes.
text,n=re.subn(r'(?m)^([ \t]*)[^\n;]+?\(\*(png_\w+)\) \([^\n;]*\);$',lambda m:m[1]+'__typeof__(&'+m[2]+') '+m[2]+';',before.decode())
assert n==19,n
text='/* Altered static dispatch declarations: match the pinned modern libpng API. */\n'+text
p.write_text(text)
receipts.append({'upstream':'libsdl-org/SDL_image@220be3fd43a85921138072ed847b7e4bc5ad163e','path':'IMG_png.c','upstreamGitBlob':blob,
 'beforeSha256':hashlib.sha256(before).hexdigest(),'afterSha256':hashlib.sha256(text.encode()).hexdigest(),'declarations':n,
 'scope':'Exact libpng static dispatch types from the included native header; unchanged decoder bodies'})
(out/'native-library-adapter.json').write_text(json.dumps({'files':receipts},indent=2)+'\n')
