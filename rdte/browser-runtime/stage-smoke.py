#!/usr/bin/env python3
"""Stage existing generated diagnostic content; never interpret or merge rules."""
import hashlib,json,re,shutil,sys,zipfile
from pathlib import Path
work=Path(sys.argv[1]).resolve();stage=Path(sys.argv[2]).resolve();dist=work/'dist'
source_commit=sys.argv[3] if len(sys.argv)>3 else 'af3f9ec846c5745f756ae6041ba5977e4116411d'
assert re.fullmatch('[a-f0-9]{40}',source_commit)
receipt=json.loads((stage/'pipeline-receipt.json').read_text())
archive=stage/'signal-frontier-source.zip';b=archive.read_bytes()
assert receipt['sourceArchiveSHA256']==hashlib.sha256(b).hexdigest()
game=dist/'game';game.mkdir()
with zipfile.ZipFile(archive) as z:
 assert z.testzip() is None
 for info in z.infolist():
  p=(game/info.filename).resolve();assert p.is_relative_to(game)
  assert info.filename.startswith(('data/SF_ORIGINAL/','user/mods/signal-frontier/','user/mods/sf-profile-research/')),info.filename
  z.extract(info,game)
entries=[]
for base,prefix in [(dist/'stock/data','data'),(game,'')]:
 for p in sorted(base.rglob('*')):
  if p.is_file():
   b=p.read_bytes();path='/'.join(x for x in [prefix,p.relative_to(base).as_posix()] if x)
   entries.append({'path':path,'url':p.relative_to(dist).as_posix(),'sha256':hashlib.sha256(b).hexdigest(),'size':len(b)})
fixtures=Path(__file__).resolve().parent/'fixtures'
native=json.loads((fixtures/'native-strategic-save.json').read_text())
save=(fixtures/native['fixtureFile']).read_bytes()
assert len(save)==native['size'] and hashlib.sha256(save).hexdigest()==native['sha256']
(dist/'native-fixture.asav').write_bytes(save)
native['url']='native-fixture.asav'
(dist/'smoke-input.json').write_text(json.dumps({'files':entries,'pipeline':receipt,'gameSource':'SemperSupra/oxce-mod-studio@'+source_commit,'nativeSave':native,'qualification':'DIAGNOSTIC_STARTUP_ONLY'},separators=(',',':')))
shutil.copy(stage/'pipeline-receipt.json',work/'evidence/game-pipeline-receipt.json')
