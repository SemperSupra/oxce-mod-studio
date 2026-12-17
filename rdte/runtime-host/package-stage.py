#!/usr/bin/env python3
"""Verify a real staged archive and expose its bytes as immutable web objects.

No assets are synthesized here. The original source-pipeline gate is preserved.
Called by build-content.mjs after an actual source build.
"""
import hashlib
import json
import pathlib
import re
import stat
import sys
import unicodedata
import zipfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def path_ok(value):
    parts = value.split('/')
    return bool(value) and len(value) <= 1024 and all(
        part not in ('', '.', '..') and part.lower() != '.git'
        and not re.search(r'[\\<>:"|?*\x00-\x1f]', part)
        and not re.search(r'[. ]$', part)
        and not re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', part, re.I)
        and unicodedata.normalize('NFC', part) == part for part in parts)


def emit_object(out, data):
    digest = sha(data)
    path = out / 'objects' / digest
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError('Object digest collision')
    else:
        path.write_bytes(data)
    return {'sha256': digest, 'size': len(data), 'url': 'objects/' + digest}


def package(stage, output, descriptor):
    project = json.loads(descriptor.read_bytes())
    selected = project['build']['artifacts'][project['runtime']['content']['artifact']]
    for path in (selected['archive'], selected['receipt']):
        if not path_ok(path):
            raise ValueError('Unsafe artifact path')
    receipt_bytes = (stage / selected['receipt']).read_bytes()
    receipt = json.loads(receipt_bytes)
    archive_path = stage / selected['archive']
    archive_bytes = archive_path.read_bytes()
    if sha(archive_bytes) != receipt['sourceArchiveSHA256'] or len(archive_bytes) != receipt['sourceArchiveBytes']:
        raise ValueError('Archive differs from pipeline receipt')
    allowed = [m['from'] + '/' for m in project['runtime']['content']['mappings']]
    files, seen, size = [], set(), 0
    with zipfile.ZipFile(archive_path) as archive:
        entries = archive.infolist()
        if not 0 < len(entries) <= 16384:
            raise ValueError('Invalid archive file count')
        for item in entries:
            if item.is_dir():
                continue
            name, mode = item.filename, item.external_attr >> 16
            if not path_ok(name) or not any(name.startswith(prefix) for prefix in allowed):
                raise ValueError('Unexpected staged path: ' + name)
            if stat.S_ISLNK(mode) or item.flag_bits & 1:
                raise ValueError('Links and encrypted archive members are unsupported')
            if name.lower() in seen:
                raise ValueError('Duplicate or case-colliding archive member: ' + name)
            seen.add(name.lower())
            size += item.file_size
            if size > 512 * 1024 * 1024:
                raise ValueError('Archive exceeds resource budget')
            data = archive.read(item)  # zipfile verifies each member CRC.
            files.append({'path': name, **emit_object(output, data)})
    for name in seen:
        parts = name.split('/')
        if any('/'.join(parts[:i]) in seen for i in range(1, len(parts))):
            raise ValueError('File/directory collision')
    files.sort(key=lambda item: item['path'].encode('utf-16-be'))
    pairs = [[item['path'], item['sha256']] for item in files]
    tree_hash = sha(json.dumps(pairs, ensure_ascii=False, separators=(',', ':')).encode())
    if len(files) != receipt['sourceFileCount']:
        raise ValueError('Staged member count differs from source receipt')
    result = {'archive': {'sha256': sha(archive_bytes), 'size': len(archive_bytes)},
              'pipelineReceipt': emit_object(output, receipt_bytes),
              'contentTreeSha256': tree_hash, 'files': files,
              'missionSourceGate': receipt['missionSourceGate']}
    (output / 'stage-files.json').write_text(json.dumps(result, indent=2) + '\n')
    return result


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit('usage: package-stage.py STAGE OUTPUT PROJECT_DESCRIPTOR')
    package(*(pathlib.Path(value) for value in sys.argv[1:]))
