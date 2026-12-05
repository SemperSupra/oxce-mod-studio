#!/usr/bin/env python3
"""Obtain only the already-public example source at an immutable revision.

Each extracted file is checked against its exact Git blob identity. No Git
clone/fetch, private history, credentials in files, or original retail media.
"""
import hashlib
import io
import json
import os
import pathlib
import re
import sys
import tarfile
import urllib.request

from importlib.machinery import SourceFileLoader

path_ok = SourceFileLoader('stage_paths', str(pathlib.Path(__file__).with_name('package-stage.py'))).load_module().path_ok
REPOSITORY = 'SemperSupra/oxce-mod-studio'
COMMIT = 'af3f9ec846c5745f756ae6041ba5977e4116411d'
PREFIX = 'rdte/portfolio-snapshot/signal-frontier/'


def get(url, authenticated=False):
    headers = {'User-Agent': 'oxce-runtime-content-qualification'}
    if authenticated and os.environ.get('GITHUB_TOKEN'):
        headers['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=90) as response:
        return response.read(128 * 1024 * 1024 + 1)


def main(output, commit=COMMIT):
    if not re.fullmatch(r'[0-9a-f]{40}', commit):
        raise ValueError('Expected immutable public Git commit')
    output.mkdir()
    tree = json.loads(get(f'https://api.github.com/repos/{REPOSITORY}/git/trees/{commit}?recursive=1', True))
    if tree.get('truncated'):
        raise ValueError('Truncated source tree')
    expected = {entry['path'][len(PREFIX):]: entry for entry in tree['tree']
                if entry['path'].startswith(PREFIX) and entry['type'] == 'blob'}
    if not expected or any(entry['mode'] != '100644' for entry in expected.values()):
        raise ValueError('Unexpected source type/mode')
    archive = get(f'https://codeload.github.com/{REPOSITORY}/tar.gz/{commit}')
    if len(archive) > 128 * 1024 * 1024:
        raise ValueError('Source archive exceeds budget')
    project = output / 'project'
    project.mkdir()
    extracted = set()
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as package:
        for item in package:
            path = item.name.partition('/')[2]
            if not path.startswith(PREFIX):
                continue
            name = path[len(PREFIX):]
            if item.isdir():
                continue
            if name not in expected or not path_ok(name) or not item.isfile() or name in extracted:
                raise ValueError('Unexpected source member: ' + name)
            data = package.extractfile(item).read()
            digest = hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest()
            if digest != expected[name]['sha']:
                raise ValueError('Source Git blob mismatch: ' + name)
            target = project / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            extracted.add(name)
    if extracted != set(expected):
        raise ValueError('Source archive did not cover the expected project')
    (output / 'source-list.json').write_text(json.dumps(sorted(extracted)) + '\n')
    receipt = {'repository': REPOSITORY, 'commit': commit, 'sourcePrefix': PREFIX,
               'archiveSha256': hashlib.sha256(archive).hexdigest(),
               'files': {name: expected[name]['sha'] for name in sorted(expected)}}
    (output / 'example-source-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({'commit': commit, 'verifiedGitBlobs': len(extracted)}))


if __name__ == '__main__':
    if len(sys.argv) not in (2, 4) or (len(sys.argv) == 4 and sys.argv[2] != '--commit'):
        raise SystemExit('usage: prepare-example.py NEW_OUTPUT_DIRECTORY [--commit EXACT_PUBLIC_COMMIT]')
    main(pathlib.Path(sys.argv[1]), sys.argv[3] if len(sys.argv) == 4 else COMMIT)
