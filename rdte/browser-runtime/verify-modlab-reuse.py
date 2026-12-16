#!/usr/bin/env python3
"""Retain an actual measured ModLab build while checking its complete identity."""
import hashlib,json,shutil,sys
from pathlib import Path
adapter=Path(__file__).resolve().parent
source=Path(sys.argv[1]).resolve();work=Path(sys.argv[2]).resolve();overlay=Path(sys.argv[3]).resolve()
expected=json.loads((adapter/'modlab-reuse.json').read_text())
sha=lambda b:hashlib.sha256(b).hexdigest()
for path,digest in expected['compilerInputs'].items():
 assert sha((adapter/path).read_bytes())==digest,('compiler input changed',path)
manifest=(source/'runtime-engine.json').read_bytes()
assert sha(manifest)==expected['manifestSha256']
m=json.loads(manifest)
assert m['variant']=='modlab' and m['platformBuild']['commit']==expected['compilerCommit']
assert m['upstream']=={'repository':'MeridianOXC/OpenXcom','commit':'668880bb756852f0734cfe92e438e400080a2f4d'}
for f in m['instrumentation']['files']:
 p=(overlay/f['path']).resolve();assert p.is_relative_to(overlay)
 b=p.read_bytes();assert len(b)==f['size'] and sha(b)==f['sha256'],('observer differs',f['path'])
verified=[]
for f in m['files']:
 assert not Path(f['path']).is_absolute() and '..' not in Path(f['path']).parts
 p=(source/f['path']).resolve();assert p.is_relative_to(source) and p.is_file()
 b=p.read_bytes();assert len(b)==f['size'] and sha(b)==f['sha256'],f['path']
 verified.append((f['path'],p))
target=work/'dist/modlab';assert not target.exists();target.mkdir(parents=True)
for name,p in verified:
 dest=target/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dest)
(target/'runtime-engine.json').write_bytes(manifest)
receipt={'reused':True,'priorRun':expected['run'],'compilerCommit':expected['compilerCommit'],
 'manifestSha256':sha(manifest),'wasmSha256':m['wasmSha256'],'factorySha256':m['factorySha256'],
 'verifiedFiles':len(verified),'observerFiles':len(m['instrumentation']['files']),
 'scope':'Exact previously compiled ModLab package; current source, runtime and gameplay qualification remain separate'}
(work/'evidence/modlab-reuse.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt))
