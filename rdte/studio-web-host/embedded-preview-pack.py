#!/usr/bin/env python3
"""Archive the exact clean, already assembled public review trees.
No deployment, host admission, or runtime acceptance is implied by packaging.
"""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

GAME = '84ff64919384049dae8bf1391332442a0e141ce7'
ARCHIVE = '429a410b53914c414bc9bb79886b5ef678884d6b2b6948c643354bd473448153'
RUNTIME = 'b3fd65db9f1ac9b87c6356ce43458ec425cc1ae6'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def main(root, output):
    receipt = json.loads((root/'embedded-assembly-receipt.json').read_text())
    assert receipt['sourceCommit'] == GAME and receipt['gameArchiveSha256'] == ARCHIVE
    assert receipt['runtimeSourceCommit'] == RUNTIME and receipt['missionSourceGate'] == 'BLOCKED'
    assert set(receipt['engineIdentities']) == {'stock','modlab'}
    assert receipt['sourceFiles'] == 64
    assert not (root/'site/rebuilt').exists() and not (root/'site/restored').exists()
    assert (root/'site/workshop/index.html').is_file()
    assert (root/'site/studio/index.html').is_file()
    for name in ('index.html','fake.html','service-worker.js'):
        assert (root/'webview'/name).is_file()
    paths=[]
    for part in ('site','webview'):
        for p in (root/part).rglob('*'):
            if p.is_symlink(): raise ValueError('Unexpected symbolic link')
            if not p.is_file(): continue
            rel=p.relative_to(root).as_posix()
            if p.suffix.lower() in ('.sav','.asav','.pem','.key','.pfx','.p12') or p.name.lower() in ('.env','.git'):
                raise ValueError('Unexpected state or key in preview: '+rel)
            paths.append((rel,p))
    paths.sort()
    entries=[]
    with zipfile.ZipFile(output,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        def add(name,data):
            info=zipfile.ZipInfo(name,date_time=(2026,1,1,0,0,0))
            info.compress_type=zipfile.ZIP_DEFLATED
            info.external_attr=0o100644<<16
            z.writestr(info,data,compresslevel=5)
        for rel,p in paths:
            raw=p.read_bytes()
            entries.append({'path':rel,'size':len(raw),'sha256':digest(raw)})
            add(rel,raw)
        manifest={'format':'oxce-public-review-bundle/v1','gameSource':GAME,'gameArchiveSha256':ARCHIVE,
                  'runtimeSource':RUNTIME,'qualification':'SEE_EXACT_RUN_RECEIPT',
                  'deployment':'NOT_DEPLOYED','missionSourceGate':'BLOCKED',
                  'entrypoints':{'workshop':'/workshop/','studio':'/studio/?project=signal-frontier',
                                 'webview':'separate HTTPS wildcard static origin'},
                  'files':entries}
        add('preview-manifest.json',(json.dumps(manifest,indent=2)+'\n').encode())
        add('README.txt',("""Signal Frontier R8 / OXCE browser review bundle
This is the actual compiled stock and ModLab WASM application and the source-built MIT Code OSS Studio host.
Diagnostic RDT&E only. Tactical mission gate BLOCKED; not a complete game or production release.
No test saves, edits, credentials or TLS keys are included. Corresponding engine source and license notices remain in the original application trees.

Hosting:
- For standalone stock OXCE or ModLab, serve site/workshop/ on an HTTPS static origin (localhost is suitable for local testing). Use the actual workshop menu to choose Play or Debug/Validate and explicitly acknowledge diagnostic mode. Serve WASM as application/wasm and preserve asset bytes. Do not open index.html via file://.
- For browser Studio, serve the unmodified site/ tree at an HTTPS origin root. Serve webview/ separately on a trusted wildcard HTTPS static origin. Provide site/studio/host-config.json containing the actual deployment's webviewEndpoint template (for example https://{{uuid}}.your-isolated-webview-host/). Preserve Code OSS origin checks. Do not replace the wildcard with a fixed origin or disable security checks.
- Open /workshop/ first to import the canonical project snapshot, then /studio/?project=signal-frontier. In Studio set its user-level Workshop URL to the actual trusted HTTPS workshop directory, including trailing slash. Use installed Play, Debug and Validate commands.
- Working-copy edits require a corresponding trusted rebuild; no deployed build service is included.
- This bundle is not a permanent public URL. Provider configuration, exact host acceptance, physical mobile input, accessibility and full game remain separate.
- preview-manifest.json inventories all unmodified application files by SHA-256. Review the matching cloud run and qualification receipt before use.
""").encode())
    with zipfile.ZipFile(output) as z:
        assert z.testzip() is None
        for e in entries:
            data=z.read(e['path'])
            assert len(data)==e['size'] and digest(data)==e['sha256']
    print(json.dumps({'scope':'CLEAN_PUBLIC_REVIEW_ARCHIVE','files':len(entries),
                      'payloadBytes':sum(e['size'] for e in entries),
                      'zipBytes':output.stat().st_size,
                      'sha256':digest(output.read_bytes()),'deployment':'NOT_DEPLOYED'}))

if __name__ == '__main__':
    if len(sys.argv)!=3: raise SystemExit('usage: embedded-preview-pack.py ASSEMBLED_ROOT NEW_ZIP')
    main(*(Path(x).resolve() for x in sys.argv[1:]))
