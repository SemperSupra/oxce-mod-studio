#!/usr/bin/env python3
"""Assemble main-origin Studio and separate-origin webview static artifacts."""
import hashlib
import json
import pathlib
import shutil
import sys
import zipfile

repo, core, source, evidence, output = [pathlib.Path(x).resolve() for x in sys.argv[1:]]
host = output / 'site/studio'
isolated = output / 'webview'
host.mkdir(parents=True, exist_ok=True)
isolated.mkdir(parents=True, exist_ok=True)
shutil.copytree(core, host / 'code', dirs_exist_ok=True)
shutil.copyfile(repo / 'LICENSE.txt', host / 'code/LICENSE.txt')
shutil.copyfile(repo / 'ThirdPartyNotices.txt', host / 'code/ThirdPartyNotices.txt')
for name in ['index.html', 'main.mjs', 'README.md', 'INSTALLATION.md', 'LICENSE']:
    shutil.copyfile(pathlib.Path(__file__).parent / name, host / name)
(host / 'host-config.json').write_text(json.dumps({'webviewEndpoint': None}, indent=2) + '\n')
shutil.copytree(source / 'rdte/studio-workspace/packages/repository-workspace/src', host / 'repository', dirs_exist_ok=True)
shutil.copyfile(source / 'rdte/studio-workspace/packages/repository-workspace/LICENSE', host / 'repository/LICENSE')
verified = json.loads((evidence / 'archive-verification.json').read_text())
vsix = evidence / 'oxce-mod-studio-0.0.1.vsix'
assert hashlib.sha256(vsix.read_bytes()).hexdigest() == verified['archive_sha256']
yaml = evidence / 'vscode-yaml-2.0.0-400.vsix'
assert hashlib.sha256(yaml.read_bytes()).hexdigest() == '4bba62ccda962b720dcb0829e85cf4109c94e86653dcd39fd7500c3687ad8c60'
for archive, name in [(vsix, 'studio'), (yaml, 'yaml')]:
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        for info in z.infolist():
            if not info.filename.startswith('extension/') or info.is_dir():
                continue
            rel = pathlib.PurePosixPath(info.filename).relative_to('extension')
            assert '..' not in rel.parts
            target = host / 'extensions' / name / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(z.read(info))
studio_manifest = json.loads((host / 'extensions/studio/package.json').read_text())
assert studio_manifest['browser'] == './dist/extension.js' and 'extensionKind' not in studio_manifest
assert 'onFileSystem:oxce-source' in studio_manifest['activationEvents']
assert hashlib.sha256((host / 'extensions/studio/dist/extension.js').read_bytes()).hexdigest() == verified['matched_sha256']['dist/extension.js']
pre = host / 'code/out/vs/workbench/contrib/webview/browser/pre'
for name in ['index.html', 'fake.html', 'service-worker.js']:
    shutil.copyfile(pre / name, isolated / name)
shutil.copyfile(repo / 'LICENSE.txt', isolated / 'LICENSE.txt')
shutil.copyfile(repo / 'ThirdPartyNotices.txt', isolated / 'ThirdPartyNotices.txt')
receipt = {'schema': 1, 'scope': 'STATIC_CODE_OSS_STUDIO_ASSEMBLY',
           'codeOssCommit': '661626d0e72f97806550790a98fb87116c9db825',
           'microsoftBinaryRedistributed': False, 'marketplaceProviderRedistributed': False,
           'studioVsixSha256': verified['archive_sha256'],
           'studioBundleSha256': verified['matched_sha256']['dist/extension.js'],
           'mainOriginRoot': 'site', 'studioPath': 'studio/', 'isolatedOriginRoot': 'webview',
           'isolatedRuntimeFiles': ['index.html', 'fake.html', 'service-worker.js'],
           'webviewHostRequirement': '{{uuid}} wildcard subdomains on an isolated HTTPS origin',
           'hostConfigurationRequired': 'site/studio/host-config.json',
           'canonicalGitSynchronization': 'NOT_PROVIDED'}
(output / 'assembly-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
for name in ['site', 'webview']:
    shutil.make_archive(str(output / name), 'zip', output / name)
print(json.dumps(receipt, indent=2))
