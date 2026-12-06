#!/usr/bin/env python3
"""Compose exact public build artifacts for actual Code OSS embedded-engine QA."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import sys
import urllib.request

REPO = 'SemperSupra/oxce-mod-studio'
CODE_OSS = '661626d0e72f97806550790a98fb87116c9db825'
GAME_SOURCE = '6115cced9edb0f39ad70e496f99736c8998e611e'
GAME_ARCHIVE = 'fdf2ba191e65214a3729662def1b23ff1bc756cd9598be75aeca33cc9404d337'
YAML_VSIX = '4bba62ccda962b720dcb0829e85cf4109c94e86653dcd39fd7500c3687ad8c60'
SHARED_ADAPTER = '0c83a0d199aeb46c89c832f983ee1c57a054e15a'
ADAPTER_FILES = {
    'index.mjs': {
        'studioSha256': '531b73d4b038d1a655caee454171ebffc84b61d5dd9cc0c36d0bfabe5325fb88',
        'studioGitBlob': '586484b0124f29b5ea62b0d4e5a12e69f5dc321f',
        'sharedSha256': '6985490caf9c01f0e7a59464ad0d3d8773e9f4f29821c08005de79d7f0ea45ee',
        'sharedGitBlob': '6ad61a5db9341e68558b8727c0ced4a7ac117d29',
    },
    'indexeddb.mjs': {
        'studioSha256': '248b72acc8a56d3f6a765cda33bb92dd962c77ebf37532be2d81ef026eaa77a3',
        'studioGitBlob': '17210edbbdde0c268884f0c9cd90ecf6918ea7b3',
        'sharedSha256': '248b72acc8a56d3f6a765cda33bb92dd962c77ebf37532be2d81ef026eaa77a3',
        'sharedGitBlob': '17210edbbdde0c268884f0c9cd90ecf6918ea7b3',
    },
}
BRIDGE_SHA256 = 'b45731f6a6b2cf68be3fe686a9aff41e9538cd66d3d0ce230cbe9711772a897a'
BRIDGE_GIT_BLOB = 'af5cfd43e3bba61ea334436eff240a7cec4ed9cf'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git_blob(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\x00' + data).hexdigest()


def main(config_file, runtime_source, studio_source, output, local_workshop):
    config = json.loads(config_file.read_text())
    assert config['schema'] == 1 and re.fullmatch('[a-f0-9]{40}', config['runtimeSourceCommit'])
    spec = importlib.util.spec_from_file_location('measured_artifact_reader', runtime_source / 'rdte/runtime-host/test/prepare-browser-app.py')
    reader = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reader)
    assert reader.REPO == REPO
    output.mkdir()
    receipts = {}
    roots = {}
    for role in ['codeoss', 'studio']:
        item = config[role]
        assert isinstance(item['artifactId'], int) and item['artifactId'] > 0
        assert isinstance(item['runId'], int) and item['runId'] > 0
        assert re.fullmatch('[a-f0-9]{64}', item['sha256'])
        assert re.fullmatch('[a-f0-9]{40}', item['sourceCommit'])
        run = json.loads(reader.get(f"https://api.github.com/repos/{REPO}/actions/runs/{item['runId']}"))
        assert run['status'] == 'completed' and run['head_sha'] == item['sourceCommit']
        assert run['conclusion'] == item['runConclusion']
        if role != 'codeoss':
            assert run['conclusion'] == 'success', role + ' requires actual accepted execution evidence'
        else:
            # A built Code OSS distribution is reusable even if its independent
            # authoring journey failed. This never upgrades that journey's result.
            jobs = json.loads(reader.get(f"https://api.github.com/repos/{REPO}/actions/runs/{item['runId']}/jobs?per_page=100"))
            steps = {step['name']: step['conclusion'] for job in jobs['jobs'] for step in job['steps']}
            assert steps['Build MIT Code OSS from pinned public source'] == 'success'
            assert steps['Assemble verified extension and isolated webview static trees'] == 'success'
        metadata = json.loads(reader.get(f"https://api.github.com/repos/{REPO}/actions/artifacts/{item['artifactId']}"))
        assert not metadata['expired'] and metadata['name'] == item['artifactName']
        assert metadata['workflow_run']['id'] == item['runId']
        assert metadata['workflow_run']['head_sha'] == item['sourceCommit']
        assert metadata['digest'] == 'sha256:' + item['sha256']
        # A combined stock/ModLab site includes both corresponding-source
        # archives and exceeds the older single-engine reader's 128 MiB cap.
        # Bound this download by measured provider size, below a fixed 192 MiB.
        size = metadata['size_in_bytes']
        assert isinstance(size, int) and 0 < size <= 192 * 1024 * 1024
        url = f"https://api.github.com/repos/{REPO}/actions/artifacts/{item['artifactId']}/zip"
        headers = {'User-Agent': 'oxce-embedded-host-qualification', 'Accept': 'application/vnd.github+json'}
        if os.environ.get('GITHUB_TOKEN'):
            headers['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
        request = urllib.request.Request(url, headers=headers)
        with urllib.request.build_opener(reader.AssetRedirect()).open(request, timeout=90) as response:
            raw = response.read(size + 1)
        assert len(raw) == size, role + ' artifact download size differs'
        assert sha(raw) == item['sha256'], role + ' artifact digest differs'
        root = output / 'inputs' / role
        reader.extract(raw, root)
        roots[role] = root
        receipts[role] = dict(item)

    old_host = json.loads((roots['codeoss'] / 'assembly-receipt.json').read_text())
    assert old_host['codeOssCommit'] == CODE_OSS
    assert old_host['microsoftBinaryRedistributed'] is False
    assert (roots['codeoss'] / 'host-source-commit.txt').read_text().strip() == config['codeoss']['sourceCommit']
    reader.extract((roots['codeoss'] / 'site.zip').read_bytes(), output / 'site')
    reader.extract((roots['codeoss'] / 'webview.zip').read_bytes(), output / 'webview')
    host = output / 'site/studio'

    # Replace only the explicitly verified public extension packages. The built
    # Code OSS bytes and its unmodified webview-origin validator are retained.
    verified = json.loads((roots['studio'] / 'archive-verification.json').read_text())
    assert (roots['studio'] / 'public-source-commit.txt').read_text().strip() == config['studio']['sourceCommit']
    for name, filename, expected in [
        ('studio', 'oxce-mod-studio-0.0.1.vsix', config['studio']['vsixSha256']),
        ('yaml', 'vscode-yaml-2.0.0-400.vsix', YAML_VSIX),
    ]:
        raw = (roots['studio'] / filename).read_bytes()
        assert sha(raw) == expected
        if name == 'studio':
            assert verified['archive_sha256'] == expected
        expanded = output / 'inputs' / ('expanded-' + name)
        reader.extract(raw, expanded)
        shutil.rmtree(host / 'extensions' / name)
        shutil.copytree(expanded / 'extension', host / 'extensions' / name)
    manifest = json.loads((host / 'extensions/studio/package.json').read_text())
    assert manifest['browser'] == './dist/extension.js' and 'extensionKind' not in manifest
    assert 'onFileSystem:oxce-source' in manifest['activationEvents']
    commands = {entry['command'] for entry in manifest['contributes']['commands']}
    assert {'oxceModStudio.playEmbedded', 'oxceModStudio.debugEmbedded', 'oxceModStudio.validateEmbedded'} <= commands
    assert sha((host / 'extensions/studio/dist/extension.js').read_bytes()) == verified['matched_sha256']['dist/extension.js']
    repository = studio_source / 'rdte/studio-workspace/packages/repository-workspace/src'
    for path in repository.glob('*.mjs'):
        shutil.copyfile(path, host / 'repository' / path.name)

    # Reuse the existing trusted source builder and packager, not an earlier
    # game revision. Its measured engine and workspace inputs remain pinned.
    expected = {'kind': 'local-rebuild', 'sourceCommit': GAME_SOURCE,
                'gameArchiveSha256': GAME_ARCHIVE, 'sourceFiles': 63,
                'generatedFiles': 98}
    assert config['workshop'] == expected
    built = json.loads((local_workshop / 'assembly-inputs.json').read_text())
    assert built == {'enginePackages': reader.ENGINE_PACKAGES,
                     'adapterCommit': reader.ADAPTER_COMMIT,
                     'adapterBlobs': reader.ADAPTER_BLOBS}
    receipts['workshop'] = {'kind': 'actual-local-source-rebuild',
                            'expected': expected, 'buildInputs': built}
    workshop = output / 'site/workshop'
    shutil.copytree(local_workshop / 'site', workshop)
    release = json.loads((workshop / 'release.json').read_text())
    assert release['format'] == 'oxce-workshop/release/v1'
    assert sorted(engine['id'] for engine in release['engines']) == ['modlab', 'stock']

    def checked(entry, base=workshop):
        name = entry['url']
        assert name and not name.startswith('/') and '\\' not in name and '..' not in Path(name).parts
        data = (base / name).read_bytes()
        assert len(data) == entry['size'] and sha(data) == entry['sha256']
        return data

    source = json.loads(checked(release['sourceSnapshot']))
    build = json.loads(checked(release['gameBuild']))
    assert source['projectId'] == 'signal-frontier' and source['commit'] == GAME_SOURCE
    assert source['repository'] == f'https://github.com/{REPO}'
    assert len(source['files']) == 63 and len(build['files']) == 98
    assert source['treeSha256'] == build['source']['treeSha256']
    assert build['source']['commit'] == GAME_SOURCE and build['archive']['sha256'] == GAME_ARCHIVE
    assert build['pipeline']['exitCode'] == 3 and build['pipeline']['missionSourceGate'] == 'BLOCKED'
    source_root = (workshop / release['sourceSnapshot']['url']).parent
    for entry in source['files']:
        checked(entry, source_root)
    identities = {}
    for engine in release['engines']:
        entry = json.loads(checked(engine['manifest']))
        engine_root = (workshop / engine['manifest']['url']).parent
        identity = entry['identity']
        assert identity['variant'] == engine['id']
        assert sha(checked(entry['factory'], engine_root)) == identity['factorySha256']
        assert sha(checked(entry['wasm'], engine_root)) == identity['wasmSha256']
        identities[engine['id']] = identity
    # Compose the already-published shared adapter into the host. The VSIX is
    # unchanged: its older bundled adapter omits only the clean-adoption export.
    # The actual browser journey qualifies that package against this same store.
    adapter_entries = {Path(entry['url']).name: entry for entry in release['workspaceAdapter']}
    adapter_hashes = {}
    for name, pins in ADAPTER_FILES.items():
        original = (host / 'repository' / name).read_bytes()
        assert sha(original) == pins['studioSha256'] and git_blob(original) == pins['studioGitBlob']
        data = checked(adapter_entries[name])
        assert sha(data) == pins['sharedSha256'] and git_blob(data) == pins['sharedGitBlob']
        assert data == (workshop / 'workspace' / name).read_bytes()
        (host / 'repository' / name).write_bytes(data)
        assert (workshop / 'workspace' / name).read_bytes() == (host / 'repository' / name).read_bytes()
        adapter_hashes[name] = sha(data)
    bridge = (host / 'repository/bridge.mjs').read_bytes()
    assert bridge == (repository / 'bridge.mjs').read_bytes()
    assert sha(bridge) == BRIDGE_SHA256 and git_blob(bridge) == BRIDGE_GIT_BLOB
    receipt = {'schema': 1, 'scope': 'EXACT_PUBLIC_CODEOSS_EMBEDDED_RUNTIME_ASSEMBLY',
               'inputs': receipts, 'codeOssCommit': CODE_OSS, 'sourceCommit': GAME_SOURCE,
               'runtimeSourceCommit': config['runtimeSourceCommit'],
               'sourceTreeSha256': source['treeSha256'], 'sourceFiles': len(source['files']),
               'gameArchiveSha256': GAME_ARCHIVE, 'missionSourceGate': 'BLOCKED',
               'sharedHostAdapterCommit': SHARED_ADAPTER, 'sharedHostAdapterSha256': adapter_hashes,
               'adapterComposition': {'unchangedVsix': True, 'studioSourceCommit': config['studio']['sourceCommit'],
                                      'sharedSourceCommit': SHARED_ADAPTER, 'files': ADAPTER_FILES,
                                      'preservedBridgeSha256': BRIDGE_SHA256, 'preservedBridgeGitBlob': BRIDGE_GIT_BLOB},
               'engineIdentities': identities,
               'studioVsixSha256': config['studio']['vsixSha256'],
               'studioBundleSha256': verified['matched_sha256']['dist/extension.js'],
               'codeOssAuthoringAcceptance': 'NOT_TRANSFERRED_FROM_BUILD_ARTIFACT',
               'runtimeAcceptance': 'NOT_RUN', 'completeGame': 'NOT_QUALIFIED'}
    (output / 'embedded-assembly-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps(receipt, indent=2))


if __name__ == '__main__':
    if len(sys.argv) != 6:
        raise SystemExit('usage: embedded-assemble.py INPUTS_JSON RUNTIME_SOURCE_ROOT STUDIO_SOURCE_ROOT NEW_OUTPUT_ROOT LOCAL_WORKSHOP_ROOT')
    main(*(Path(value).resolve() for value in sys.argv[1:]))
