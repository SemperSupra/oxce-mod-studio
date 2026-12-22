#!/usr/bin/env python3
"""Stage and verify original public workshop bytes; no deployment or authority."""
import hashlib
import json
from pathlib import Path
import shutil
import sys

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def require(condition, message):
    if not condition:
        raise ValueError(message)

def inventory(root, *, exclude_inventory=False):
    require(root.is_dir() and not root.is_symlink(), 'invalid inventory root')
    entries=[]
    for p in sorted(root.rglob('*')):
        rel=p.relative_to(root).as_posix()
        require(not p.is_symlink(), 'symlink in tree: '+rel)
        require(all(part.lower() != '.git' and part.lower() != '.env'
                    and not part.lower().startswith('.env.')
                    for part in p.relative_to(root).parts),
                'unexpected repository or environment path: '+rel)
        if p.is_dir():
            continue
        require(p.is_file(), 'non-regular file in tree: '+rel)
        require(p.suffix.lower() not in ('.sav','.asav','.pem','.key','.pfx','.p12'),
                'unexpected save or credential: '+rel)
        if exclude_inventory and rel=='preview-inventory.json':
            continue
        entries.append({'path':rel,'size':p.stat().st_size,'sha256':sha(p)})
    return entries

def stage(workshop,root):
    require(not root.resolve().is_relative_to(workshop.resolve()),
            'stage destination must be outside workshop')
    expected=inventory(workshop)
    root.mkdir()
    shutil.copytree(workshop,root/'preview',symlinks=True)
    require(inventory(root/'preview')==expected, 'source/staged file identity differs')
    (root/'.nojekyll').write_bytes(b'')
    (root/'index.html').write_text("""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Signal Frontier — an original survey-and-investigation game for OXCE. Play the development preview in your browser.">
<title>Signal Frontier — play the preview</title>
<style>body{font:1.1rem system-ui;max-width:48rem;margin:4rem auto;padding:1rem;background:#141d2a;color:#ecf0f3}a{color:#7ed9f4}h1{font-size:2rem}:focus-visible{outline:3px solid #7ed9f4;outline-offset:2px}</style>
</head>
<body>
<header><h1>Signal Frontier</h1></header>
<main>
<p>Signal Frontier is an original survey-and-investigation game for OXCE.</p>
<p><a href="preview/">Play Signal Frontier in your browser</a></p>
<p>The game itself is a visual canvas game; keyboard/screen-reader play is not yet supported.</p>
<p>Signal Frontier code is Apache-2.0 and creative content is CC BY 4.0; names and logos are excluded. See the <a href="https://github.com/SemperSupra/oxce-mods/blob/main/LICENSING.md">distribution licensing terms</a> for attribution and scope. OXCE is GPL-3.0; Studio and third-party files retain their applicable license notices.</p>
<p>This is a development preview (chapters I–IV). It is not a finished game.</p>
<p>The source gate passes (PASS_RUNTIME_UNVERIFIED); the complete campaign is not qualified.</p>
</main>
<footer><p>The workshop also carries diagnostics and validation tools for the project. The separate browser Studio host requires its own trusted isolated webview origin.</p></footer>
</body></html>
""",encoding='utf-8')
    manifest={'scope':'CLEAN_STATIC_WORKSHOP_STAGE','deployment':'NOT_DEPLOYED','files':inventory(root,exclude_inventory=True)}
    (root/'preview-inventory.json').write_text(json.dumps(manifest,sort_keys=True,indent=2)+'\n')
    verify(root)
def verify(root):
    manifest_path=root/'preview-inventory.json'
    require(root.is_dir() and not root.is_symlink(), 'invalid stage root')
    require(manifest_path.is_file() and not manifest_path.is_symlink(), 'invalid inventory file')
    manifest=json.loads(manifest_path.read_text())
    require(manifest['scope']=='CLEAN_STATIC_WORKSHOP_STAGE', 'invalid stage scope')
    require(manifest['deployment']=='NOT_DEPLOYED', 'invalid deployment claim')
    require(manifest['files']==inventory(root,exclude_inventory=True), 'staged file identity differs')
    require(sum(e['size'] for e in manifest['files']) <= 10**9, 'stage size exceeds limit')
    print(json.dumps({'files':len(manifest['files']),'bytes':sum(e['size'] for e in manifest['files']),
          'inventorySha256':sha(root/'preview-inventory.json'),'deployment':'NOT_DEPLOYED'}))
if __name__=='__main__':
    if len(sys.argv)==4 and sys.argv[1]=='stage':
        stage(Path(sys.argv[2]),Path(sys.argv[3]))
    elif len(sys.argv)==3 and sys.argv[1]=='verify':
        verify(Path(sys.argv[2]))
    else:
        raise SystemExit('usage: stage.py stage WORKSHOP NEW_ROOT | verify ROOT')
