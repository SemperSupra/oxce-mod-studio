#!/usr/bin/env python3
"""Reuse a measured compiled package only while every compiler input still matches."""
import hashlib,json,shutil,sys
from pathlib import Path
adapter=Path(__file__).resolve().parent;source=Path(sys.argv[1]).resolve();work=Path(sys.argv[2]).resolve()
expected=json.loads((adapter/'stock-reuse.json').read_text())
sha=lambda b:hashlib.sha256(b).hexdigest()
for path,digest in expected['compilerInputs'].items():
 b=(adapter/path).read_bytes()
 if path=='build-engine.sh':
  line=b'if [ "${OXCE_DEPENDENCIES_ONLY:-0}" = 1 ]; then exit 0; fi\n'
  assert b.count(line)==1;b=b.replace(line,b'',1)
 assert sha(b)==digest,('compiler input changed',path)
manifest=(source/'runtime-engine.json').read_bytes();assert sha(manifest)==expected['manifestSha256']
m=json.loads(manifest);assert m['platformBuild']['commit']==expected['compilerCommit']
for f in m['files']:
 p=(source/f['path']).resolve();assert p.is_relative_to(source) and p.is_file()
 b=p.read_bytes();assert len(b)==f['size'] and sha(b)==f['sha256'],f['path']
target=work/'dist/stock';assert not target.exists();shutil.copytree(source,target)
receipt={'reused':True,'priorRun':expected['run'],'compilerCommit':expected['compilerCommit'],'manifestSha256':sha(manifest),
 'wasmSha256':m['wasmSha256'],'factorySha256':m['factorySha256'],'verifiedFiles':len(m['files']),
 'scope':'Exact compiled stock package only; current browser/game qualification remains required'}
(work/'evidence/stock-reuse.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
