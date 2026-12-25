/* SPDX-License-Identifier: GPL-3.0-or-later
 * Hermetic checks for the local build bundle importer. Fixtures are small
 * synthetic bundles with real digests; no network, engine or browser is
 * involved. This does not assert browser or gameplay acceptance.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { importLocalBuild } from '../local-build.mjs';
import { packZip } from '../portable-files.mjs';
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
