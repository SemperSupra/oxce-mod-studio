#!/usr/bin/env python3
"""Assemble the actual PWA from measured public engine/content/adapter artifacts."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import sys
import urllib.request
import zipfile

REPO = 'SemperSupra/oxce-mod-studio'
ENGINE_PACKAGES = [
    {'id': 'stock', 'artifact': 15938662995,
     'archiveSHA256': '111163a5578a2e76308f0515c350083bfec39750fda52669cd900f5a3f0fdf93',
     'manifestSHA256': '802b6d685e4802ab6ee5f5b3dc32db011b5d050cc1286247b222b49452ab64a7'},
    {'id': 'modlab', 'artifact': 15938904253,
     'archiveSHA256': 'a4155caf3581084542bf606a88877cef5a6ee9deb7276d2e7c0807d6b7e2bfdd',
     'manifestSHA256': 'bf080c8286b1357507beae3a735390d47e3ba9960ad45f2f59db966fb1bf2fc3'},
]
ADAPTER_COMMIT = '0c83a0d199aeb46c89c832f983ee1c57a054e15a'
ADAPTER_BLOBS = {
    'index.mjs': '6ad61a5db9341e68558b8727c0ced4a7ac117d29',
    'indexeddb.mjs': '17210edbbdde0c268884f0c9cd90ecf6918ea7b3',
}


class AssetRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        result = super().redirect_request(req, fp, code, msg, headers, newurl)
        # GitHub's signed artifact URL is sufficient; never forward its API token.
        if result is not None:
            result.remove_header('Authorization')
        return result


def get(url):
    if not url.startswith('https://api.github.com/repos/' + REPO + '/'):
        raise ValueError('Unexpected public artifact endpoint')
    headers = {'User-Agent': 'oxce-pwa-qualification', 'Accept': 'application/vnd.github+json'}
    if os.environ.get('GITHUB_TOKEN'):
        headers['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    with urllib.request.build_opener(AssetRedirect()).open(urllib.request.Request(url, headers=headers), timeout=90) as response:
        data = response.read(128 * 1024 * 1024 + 1)
    if len(data) > 128 * 1024 * 1024:
        raise ValueError('Artifact download exceeded its budget')
    return data


def extract(package, destination):
    seen = set()
    with zipfile.ZipFile(io.BytesIO(package)) as archive:
        if archive.testzip() is not None:
            raise ValueError('Artifact CRC mismatch')
        if len(archive.infolist()) > 16384 or sum(x.file_size for x in archive.infolist()) > 512 * 1024 * 1024:
            raise ValueError('Artifact expands beyond its budget')
        for item in archive.infolist():
            path = PurePosixPath(item.filename)
            mode = (item.external_attr >> 16) & 0o170000
            if path.is_absolute() or '..' in path.parts or '\\' in item.filename or mode == stat.S_IFLNK:
                raise ValueError('Unsafe artifact path')
            if item.is_dir():
                continue
            if item.filename in seen:
                raise ValueError('Duplicate artifact member')
            seen.add(item.filename)
            target = destination.joinpath(*path.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.read(item))


def main(content, output):
    output.mkdir()
    engines = []
    for package in ENGINE_PACKAGES:
        raw = get(f"https://api.github.com/repos/{REPO}/actions/artifacts/{package['artifact']}/zip")
        if hashlib.sha256(raw).hexdigest() != package['archiveSHA256']:
            raise ValueError('Compiled engine artifact digest mismatch: ' + package['id'])
        engine = output / ('engine-' + package['id'])
        extract(raw, engine)
        manifest = (engine / 'runtime-engine.json').read_bytes()
        if hashlib.sha256(manifest).hexdigest() != package['manifestSHA256'] or json.loads(manifest)['variant'] != package['id']:
            raise ValueError('Engine manifest differs from the measured compiled package')
        engines.append(str(engine.resolve()))
    adapter = output / 'workspace-adapter'
    adapter.mkdir()
    for name, blob in ADAPTER_BLOBS.items():
        response = json.loads(get(f'https://api.github.com/repos/{REPO}/git/blobs/{blob}'))
        data = base64.b64decode(response['content'])
        if hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest() != blob:
            raise ValueError('Workspace adapter Git blob mismatch')
        (adapter / name).write_bytes(data)
    config = {'contentDirectory': str(content.resolve()), 'workspaceAdapterDirectory': str(adapter.resolve()),
              'engineDirectories': engines, 'outputDirectory': str((output / 'site').resolve()),
              'allowDiagnostic': True}
    (output / 'package-config.json').write_text(json.dumps(config, indent=2) + '\n')
    source = Path(__file__).resolve().parents[1]
    subprocess.run(['node', str(source / 'package-app.mjs'), str(output / 'package-config.json')], check=True)
    receipt = {'enginePackages': ENGINE_PACKAGES, 'adapterCommit': ADAPTER_COMMIT, 'adapterBlobs': ADAPTER_BLOBS}
    (output / 'assembly-inputs.json').write_text(json.dumps(receipt, indent=2) + '\n')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('usage: prepare-browser-app.py CONTENT_DIRECTORY NEW_OUTPUT_DIRECTORY')
    main(Path(sys.argv[1]), Path(sys.argv[2]))
