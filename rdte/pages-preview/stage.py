#!/usr/bin/env python3
"""Stage and verify original public workshop bytes; no deployment or authority."""
import hashlib
import json
from pathlib import Path
import shutil
import sys

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def inventory(root):
    entries=[]
    for p in sorted(root.rglob('*')):
        if p.is_symlink():
            raise ValueError('symlink in stage')
        if not p.is_file():
            continue
        rel=p.relative_to(root).as_posix()
        if rel=='preview-inventory.json':
            continue
        if p.suffix.lower() in ('.sav','.asav','.pem','.key','.pfx','.p12') or p.name.lower() in ('.env','.git'):
            raise ValueError('unexpected save or credential: '+rel)
        entries.append({'path':rel,'size':p.stat().st_size,'sha256':sha(p)})
    return entries

def stage(workshop,root):
    root.mkdir()
    shutil.copytree(workshop,root/'preview')
    (root/'.nojekyll').write_bytes(b'')
    (root/'index.html').write_text("""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Signal Frontier — OXCE review preview</title>
<style>body{font:1.1rem system-ui;max-width:48rem;margin:4rem auto;padding:1rem;background:#141d2a;color:#ecf0f3}a{color:#7ed9f4}h1{font-size:2rem}</style>
<h1>Signal Frontier</h1><p>Original OXCE diagnostic review build. The tactical campaign is not yet qualified.</p>
<p><a href="preview/">Open stock OXCE / ModLab workshop</a></p>
<p>Choose stock Play or ModLab Debug / Validate in the workshop. The separate browser Studio host requires its own trusted isolated webview origin.</p></html>
""",encoding='utf-8')
    manifest={'scope':'CLEAN_STATIC_WORKSHOP_STAGE','deployment':'NOT_DEPLOYED','files':inventory(root)}
    (root/'preview-inventory.json').write_text(json.dumps(manifest,sort_keys=True,indent=2)+'\n')
    verify(root)
def verify(root):
    manifest=json.loads((root/'preview-inventory.json').read_text())
    assert manifest['scope']=='CLEAN_STATIC_WORKSHOP_STAGE'
    assert manifest['deployment']=='NOT_DEPLOYED'
    assert manifest['files']==inventory(root),'staged file identity differs'
    assert sum(e['size'] for e in manifest['files']) <= 10**9
    print(json.dumps({'files':len(manifest['files']),'bytes':sum(e['size'] for e in manifest['files']),
          'inventorySha256':sha(root/'preview-inventory.json'),'deployment':'NOT_DEPLOYED'}))
if __name__=='__main__':
    if len(sys.argv)==4 and sys.argv[1]=='stage':
        stage(Path(sys.argv[2]),Path(sys.argv[3]))
    elif len(sys.argv)==3 and sys.argv[1]=='verify':
        verify(Path(sys.argv[2]))
    else:
        raise SystemExit('usage: stage.py stage WORKSHOP NEW_ROOT | verify ROOT')
