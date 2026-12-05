#!/usr/bin/env python3
"""Stage existing generated diagnostic content; never interpret or merge rules."""
import hashlib,json,shutil,sys,zipfile
from pathlib import Path
work=Path(sys.argv[1]).resolve();stage=Path(sys.argv[2]).resolve();dist=work/'dist'
receipt=json.loads((stage/'pipeline-receipt.json').read_text())
archive=stage/'signal-frontier-source.zip';b=archive.read_bytes()
assert receipt['sourceArchiveSHA256']==hashlib.sha256(b).hexdigest()
game=dist/'game';game.mkdir()
with zipfile.ZipFile(archive) as z:
 assert z.testzip() is None
 for info in z.infolist():
  p=(game/info.filename).resolve();assert p.is_relative_to(game)
  assert info.filename.startswith(('data/SF_ORIGINAL/','user/mods/signal-frontier/')),info.filename
  z.extract(info,game)
entries=[]
for base,prefix in [(dist/'stock/data','data'),(game,'')]:
 for p in sorted(base.rglob('*')):
  if p.is_file():
   b=p.read_bytes();path='/'.join(x for x in [prefix,p.relative_to(base).as_posix()] if x)
   entries.append({'path':path,'url':p.relative_to(dist).as_posix(),'sha256':hashlib.sha256(b).hexdigest(),'size':len(b)})
(dist/'smoke-input.json').write_text(json.dumps({'files':entries,'pipeline':receipt,'gameSource':'SemperSupra/oxce-mod-studio@af3f9ec846c5745f756ae6041ba5977e4116411d','qualification':'DIAGNOSTIC_STARTUP_ONLY'},separators=(',',':')))
shutil.copy(stage/'pipeline-receipt.json',work/'evidence/game-pipeline-receipt.json')
