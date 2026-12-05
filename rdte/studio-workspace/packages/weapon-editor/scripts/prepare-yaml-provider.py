#!/usr/bin/env python3
"""Prepare the pinned public YAML provider for the actual browser qualification."""
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import urllib.request
import zipfile

URL = 'https://github.com/redhat-developer/vscode-yaml/releases/download/2.0.0/vscode-yaml-2.0.0-400.vsix'
SHA256 = '4bba62ccda962b720dcb0829e85cf4109c94e86653dcd39fd7500c3687ad8c60'

assert json.loads(Path('package.json').read_text())['name'] == 'oxce-mod-studio'
payload = urllib.request.urlopen(URL, timeout=60).read()
assert hashlib.sha256(payload).hexdigest() == SHA256, 'YAML provider digest mismatch'
target = Path('.out/providers/vscode-yaml')
target.mkdir(parents=True, exist_ok=True)
Path('.out/evidence/vscode-yaml-2.0.0-400.vsix').write_bytes(payload)
with zipfile.ZipFile(io.BytesIO(payload)) as archive:
    assert archive.testzip() is None
    for name in archive.namelist():
        path = PurePosixPath(name)
        assert not path.is_absolute() and '..' not in path.parts
    manifest = json.loads(archive.read('extension/package.json'))
    assert manifest['publisher'] == 'redhat' and manifest['name'] == 'vscode-yaml'
    assert manifest['version'] == '2.0.0' and manifest['browser'] == './dist/extension-web'
    assert manifest['capabilities']['virtualWorkspaces'] is True
    archive.extractall(target)

settings = {
    'files.associations': {'*.rul': 'yaml'},
    'yaml.validate': True,
    'yaml.schemaStore.enable': False,
    'redhat.telemetry.enabled': False,
}
settings_path = Path('.out/fixture/.vscode/settings.json')
settings_path.parent.mkdir(parents=True, exist_ok=True)
settings_path.write_text(json.dumps(settings, indent=2) + '\n')
receipt = {
    'id': 'redhat.vscode-yaml', 'version': manifest['version'],
    'source': URL, 'vsixSha256': SHA256, 'license': manifest['license'],
    'browser': manifest['browser'], 'virtualWorkspaces': True,
    'workspaceSettings': settings,
}
Path('.out/evidence/yaml-provider.json').write_text(json.dumps(receipt, indent=2) + '\n')
print('Pinned official YAML browser provider prepared: ' + SHA256)
