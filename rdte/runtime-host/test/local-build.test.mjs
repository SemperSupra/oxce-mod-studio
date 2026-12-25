/* SPDX-License-Identifier: GPL-3.0-or-later
 * Hermetic checks for the local build bundle importer. Fixtures are small
 * synthetic bundles with real digests; no network, engine or browser is
 * involved. This does not assert browser or gameplay acceptance.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fetchLocalBundle, importLocalBuild, readBoundedBytes, LOCAL_BUILD_MAX_BYTES,
  createBundleLoader, campaignStorage, savesForExport } from '../local-build.mjs';
import { LIMITS, packZip, unpackZip } from '../portable-files.mjs';
import { fileTreeHash } from '../runtime-host.mjs';

const encode = text => new TextEncoder().encode(text);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const COMMIT = 'a'.repeat(40);

async function fixture(mutate = () => {}) {
  const descriptor = encode(JSON.stringify({ format: 'oxce-mod-studio/project/v0.1', id: 'demo-project' }));
  const note = encode('source note\n');
  const source = [
    { path: 'modstudio.project.json', bytes: descriptor },
    { path: 'notes.txt', bytes: note },
  ].map(file => ({ ...file, sha256: digest(file.bytes), size: file.bytes.length, url: 'objects/' + digest(file.bytes) }));
  const treeSha256 = await fileTreeHash(source);
  const payload = encode('game payload');
  const metadata = encode('name: Demo\n');
  const staged = [
    { path: 'data/payload.dat', bytes: payload },
    { path: 'user/mods/demo/metadata.yml', bytes: metadata },
  ].map(file => ({ ...file, sha256: digest(file.bytes), size: file.bytes.length, url: 'objects/' + digest(file.bytes) }));
  const contentTreeSha256 = await fileTreeHash(staged);
  const archive = encode('the standalone archive asset, not carried in the bundle');
  const receipt = encode(JSON.stringify({ sourceArchiveSHA256: digest(archive),
    sourceArchiveBytes: archive.length, missionSourceGate: 'PASS_RUNTIME_UNVERIFIED' }));
  const receiptSha256 = digest(receipt);
  const manifest = { schema: 1, projectId: 'demo-project', repository: 'https://github.com/Example/demo',
    commit: COMMIT, generation: 3, treeSha256, origin: 'trusted-source-build',
    gitOperations: 'NOT_PROVIDED', dirty: true,
    files: source.map(({ path, sha256, size, url }) => ({ path, sha256, size, url })) };
  const build = { format: 'oxce-mod-studio/runtime-content/v0.1', projectId: 'demo-project',
    source: { repository: manifest.repository, commit: COMMIT, generation: 3, treeSha256 },
    projectSha256: digest(descriptor),
    archive: { sha256: digest(archive), size: archive.length },
    pipeline: { exitCode: 0, receiptSha256, missionSourceGate: 'PASS_RUNTIME_UNVERIFIED' },
    pipelineReceipt: { sha256: receiptSha256, size: receipt.length, url: 'objects/' + receiptSha256 },
    contentTreeSha256,
    files: staged.map(({ path, sha256, size, url }) => ({ path, sha256, size, url })) };
  const objects = [...source, ...staged].map(file => ({ path: file.url, bytes: file.bytes }));
  objects.push({ path: 'objects/' + receiptSha256, bytes: receipt });
  const parts = { manifest, build, objects, receipt };
  mutate(parts);
  const zip = [
    { path: 'source-snapshot.json', bytes: encode(JSON.stringify(parts.manifest)) },
    { path: 'game-build.json', bytes: encode(JSON.stringify(parts.build)) },
    ...parts.objects,
  ];
  return { zip: new Uint8Array(await packZip(zip).arrayBuffer()), source, staged, receipt };
}

test('a pending bundle locks acquisition through library refresh, and unlocks on failure', async () => {
  const { zip } = await fixture();
  const loader = createBundleLoader();
  const read = Promise.withResolvers(), refresh = Promise.withResolvers(), accepted = Promise.withResolvers();
  const loading = loader.load(() => read.promise, loaded => {
    accepted.resolve(loaded);
    return refresh.promise;
  });
  assert.equal(loader.busy, true);
  await assert.rejects(loader.load(() => zip, assert.fail), /Already opening/);
  read.resolve(zip);
  const loaded = await accepted.promise;
  assert.equal(loaded.saveRoot, 'local.' + loaded.build.contentTreeSha256.slice(0, 40));
  assert.equal(loader.busy, true);
  refresh.resolve();
  await loading;
  assert.equal(loader.busy, false);
  await assert.rejects(loader.load(() => new Uint8Array(), assert.fail), /ZIP/);
  await assert.rejects(loader.load(() => { throw Error('read failed'); }, assert.fail), /read failed/);
  assert.equal(loader.busy, false);
});

test('identical campaign names isolate settings, session captures and stored exports by build', async () => {
  const id = 'a'.repeat(64);
  const release = campaignStorage('signal-frontier', id, 'modlab', false);
  assert.equal(release.preferences, 'settings.modlab.' + id);
  const local = campaignStorage('local.' + 'b'.repeat(40), id, 'modlab', true);
  const next = campaignStorage('local.' + 'c'.repeat(40), id, 'modlab', true);
  assert.ok(local.preferences.length <= 128);
  assert.equal(new Set([local.preferences, next.preferences, release.preferences]).size, 3);
  const last = { saves: ['last'] };
  const live = { state: 'running', capture: async () => ({ saves: ['live'] }) };
  for (const session of [live, { state: 'exited' }]) {
    for (const key of [release.namespace, next.namespace]) {
      assert.deepEqual(await savesForExport(key, local.namespace, session, last, name => [name]), [key]);
    }
    assert.deepEqual(await savesForExport(local.namespace, local.namespace, session, last, assert.fail),
      session === live ? ['live'] : last.saves);
  }
});

test('a verified bundle materializes the launch inputs', async () => {
  const { zip, source, staged, receipt } = await fixture();
  const loaded = await importLocalBuild(zip);
  assert.equal(loaded.snapshot.schema, 1);
  assert.equal(loaded.snapshot.projectId, 'demo-project');
  assert.equal(loaded.snapshot.commit, COMMIT);
  assert.equal(loaded.snapshot.generation, 3);
  assert.equal(loaded.snapshot.origin, 'local-import');
  assert.equal(loaded.snapshot.gitOperations, 'NOT_PROVIDED');
  assert.equal(loaded.snapshot.dirty, true);
  assert.equal(loaded.snapshot.treeSha256, loaded.build.source.treeSha256);
  assert.deepEqual(loaded.snapshot.files.map(file => file.path), source.map(file => file.path).sort());
  for (const file of loaded.snapshot.files) {
    assert.deepEqual(file.bytes, source.find(entry => entry.path === file.path).bytes);
  }
  assert.deepEqual(loaded.stagedFiles.map(file => file.path), staged.map(file => file.path).sort());
  assert.deepEqual(loaded.pipelineReceipt, receipt);
  assert.equal(loaded.build.contentTreeSha256, await fileTreeHash(loaded.stagedFiles));
});

test('tampered object bytes are rejected', async () => {
  const { zip } = await fixture(parts => {
    parts.objects[0] = { ...parts.objects[0], bytes: encode('forged source bytes') };
  });
  await assert.rejects(importLocalBuild(zip), /failed verification|digest/i);
});

test('a missing pipeline receipt object is rejected', async () => {
  const { zip } = await fixture(parts => {
    parts.objects = parts.objects.filter(file => file.path !== 'objects/' + digest(parts.receipt));
  });
  await assert.rejects(importLocalBuild(zip), /missing the pipeline receipt/);
});

test('a receipt the build does not name is rejected', async () => {
  const { zip } = await fixture(parts => {
    parts.build.pipeline.receiptSha256 = 'b'.repeat(64);
  });
  await assert.rejects(importLocalBuild(zip), /not the receipt the build names/);
});

test('snapshot and build tree disagreement is rejected', async () => {
  const { zip } = await fixture(parts => {
    parts.build.source.treeSha256 = 'c'.repeat(64);
  });
  await assert.rejects(importLocalBuild(zip), /disagree about the source revision/);
});

const cli = fileURLToPath(new URL('../../../scripts/bundle-local-build.mjs', import.meta.url));
function invoke(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

async function buildDirectory(t, mutate) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'workshop bundle '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { zip, source } = await fixture(mutate);
  const content = join(root, 'content');
  await mkdir(join(content, 'objects'), { recursive: true });
  for (const { path, bytes } of await unpackZip(zip)) await writeFile(join(content, path), bytes);
  const output = join(root, 'local build.zip');
  const run = () => invoke('--content', content, '--out', output);
  return { root, content, output, run, zip, source };
}

test('bundle CLI explains the workflow and rejects missing inputs', () => {
  const help = invoke('--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--content .* --out .*\.zip/);
  assert.match(help.stdout, /Bundle ZIP file/);
  assert.equal(invoke().status, 1);
});

test('bundle CLI emits only referenced objects, verifies the ZIP and refuses replacement', async t => {
  const { content, output, run, zip } = await buildDirectory(t);
  await writeFile(join(content, 'stage-files.json'), '{}');
  await writeFile(join(content, 'objects', '0'.repeat(64)), 'unlisted object');
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.sha256, digest(zip));
  assert.equal(receipt.bytes, zip.length);
  assert.equal(receipt.commit, COMMIT);
  assert.equal(receipt.runtime, 'NOT_RUN');
  assert.equal(receipt.diagnostic, false);
  assert.deepEqual(new Uint8Array(await readFile(output)), zip);
  await writeFile(output, 'keep');
  const refused = run();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /already exists/);
  assert.equal(await readFile(output, 'utf8'), 'keep');
});

test('diagnostic bundles retain their gate and exit 3', async t => {
  const { output, run } = await buildDirectory(t, ({ build }) => {
    build.pipeline.exitCode = 3;
    build.pipeline.missionSourceGate = 'FAILED';
  });
  const result = run();
  assert.equal(result.status, 3, result.stderr);
  assert.equal(JSON.parse(result.stdout).diagnostic, true);
  const { build } = await importLocalBuild(new Uint8Array(await readFile(output)));
  assert.equal(build.pipeline.missionSourceGate, 'FAILED');
});

test('bundle CLI rejects a manifest object URL that leaves content/', async t => {
  const { output, run } = await buildDirectory(t, ({ build }) => {
    build.pipelineReceipt.url = '../outside';
  });
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /digest-addressed object/);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('bundle CLI refuses linked object directories', async t => {
  const { content, root, output, run } = await buildDirectory(t);
  const objects = join(content, 'objects');
  const external = join(root, 'outside');
  await rename(objects, external);
  await symlink(external, objects, process.platform === 'win32' ? 'junction' : 'dir');
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /without links/);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('bundle CLI refuses tampered and over-budget files before writing output', async t => {
  const { content, output, run, source } = await buildDirectory(t);
  const object = join(content, source[0].url);
  await writeFile(object, 'tampered');
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /failed verification/);
  await truncate(object, LIMITS.bytes);
  const oversized = run();
  assert.equal(oversized.status, 1);
  assert.match(oversized.stderr, /workshop limit/);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

function streamOf(chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

test('the download cap is 256 MiB', () => {
  assert.equal(LOCAL_BUILD_MAX_BYTES, 256 * 1024 * 1024);
});

test('readBoundedBytes joins chunks under the cap', async () => {
  const bytes = await readBoundedBytes(streamOf([encode('ab'), encode('cd')]), 4);
  assert.deepEqual(bytes, encode('abcd'));
});

test('readBoundedBytes accepts a total of exactly the cap across chunk boundaries', async () => {
  const bytes = await readBoundedBytes(streamOf([encode('abc'), encode('d')]), 4);
  assert.deepEqual(bytes, encode('abcd'));
});

test('readBoundedBytes rejects a single chunk over the cap', async () => {
  await assert.rejects(readBoundedBytes(streamOf([encode('abcde')]), 4), /exceeds the download limit/);
});

test('readBoundedBytes rejects a total that crosses the cap across chunks', async () => {
  await assert.rejects(readBoundedBytes(streamOf([encode('abc'), encode('de')]), 4), /exceeds the download limit/);
});

function fakeResponse({ status = 200, url = 'https://example.com/bundle.zip', headers = {}, body = null } = {}) {
  return { ok: status >= 200 && status < 300, status, url,
    headers: { get: name => headers[name.toLowerCase()] ?? null }, body };
}

test('fetchLocalBundle returns the downloaded bytes', async () => {
  const fetchImpl = async (href, init) => {
    assert.equal(href, 'https://example.com/bundle.zip');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'follow');
    return fakeResponse({ headers: { 'content-length': '4' }, body: streamOf([encode('ab'), encode('cd')]) });
  };
  assert.deepEqual(await fetchLocalBundle('https://example.com/bundle.zip', { fetchImpl }), encode('abcd'));
});

test('fetchLocalBundle rejects a non-HTTPS URL without fetching', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; };
  await assert.rejects(fetchLocalBundle('http://example.com/bundle.zip', { fetchImpl }), /must use HTTPS/);
  assert.equal(called, false);
});

test('fetchLocalBundle rejects a download that redirects away from HTTPS', async () => {
  const fetchImpl = async () => fakeResponse({ url: 'http://example.com/bundle.zip', body: streamOf([encode('ab')]) });
  await assert.rejects(fetchLocalBundle('https://example.com/bundle.zip', { fetchImpl }), /redirected away from HTTPS/);
});

test('fetchLocalBundle rejects a declared Content-Length over the cap before reading the body', async () => {
  const fetchImpl = async () => fakeResponse({ headers: { 'content-length': '5' }, body: null });
  await assert.rejects(fetchLocalBundle('https://example.com/bundle.zip', { fetchImpl, maxBytes: 4 }),
    /exceeds the download limit/);
});

test('fetchLocalBundle rejects a streamed body over the cap', async () => {
  const fetchImpl = async () => fakeResponse({ body: streamOf([encode('abcde')]) });
  await assert.rejects(fetchLocalBundle('https://example.com/bundle.zip', { fetchImpl, maxBytes: 4 }),
    /exceeds the download limit/);
});

test('fetchLocalBundle surfaces an HTTP failure status', async () => {
  const fetchImpl = async () => fakeResponse({ status: 404 });
  await assert.rejects(fetchLocalBundle('https://example.com/bundle.zip', { fetchImpl }), /could not be downloaded \(404\)/);
});

test('fetchLocalBundle maps an aborted download to a timeout', async () => {
  const fetchImpl = (href, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      reject(error);
    });
  });
  await assert.rejects(fetchLocalBundle('https://example.com/bundle.zip', { fetchImpl, timeoutMs: 5 }), /timed out/);
});
