/* Verify a real source build's web projection. This does not launch an engine. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { verifyFiles, fileTreeHash, sha256, readProject, relativePath } from '../runtime-host.mjs';
const root = resolve(process.argv[2]);
const readJSON = async name => JSON.parse(await readFile(resolve(root, name), 'utf8'));
async function hydrate(entries) {
  return Promise.all(entries.map(async file => {
    relativePath(file.url);
    assert.equal(file.url, `objects/${file.sha256}`);
    return { ...file, bytes: new Uint8Array(await readFile(resolve(root, file.url))) };
  }));
}
const snapshot = await readJSON('source-snapshot.json'), build = await readJSON('game-build.json');
const source = await verifyFiles(await hydrate(snapshot.files));
const staged = await verifyFiles(await hydrate(build.files));
assert.equal(await fileTreeHash(source), snapshot.treeSha256);
assert.equal(await fileTreeHash(staged), build.contentTreeSha256);
assert.deepEqual(build.source, { repository: snapshot.repository, commit: snapshot.commit,
  generation: snapshot.generation, treeSha256: snapshot.treeSha256 });
const descriptor = source.find(file => file.path === 'modstudio.project.json');
const project = readProject(descriptor.bytes);
assert.equal(build.projectSha256, descriptor.sha256);
const [receiptFile] = await hydrate([build.pipelineReceipt]);
assert.equal(await sha256(receiptFile.bytes), build.pipeline.receiptSha256);
const receipt = JSON.parse(new TextDecoder().decode(receiptFile.bytes));
assert.equal(receipt.sourceArchiveSHA256, build.archive.sha256);
assert.equal(receipt.sourceArchiveBytes, build.archive.size);
assert.equal(receipt.missionSourceGate, build.pipeline.missionSourceGate);
assert.equal(build.pipeline.exitCode, 3);
assert.equal(receipt.missionSourceGate, 'BLOCKED');
assert.equal(build.archive.sha256, 'ee79622513430605c5d4ee7575d60caf6300877eee43f7d2e93ff4ad67a4dd32');
assert.equal(staged.length, 96);
const displayPath = 'user/mods/signal-frontier/Ruleset/11-display.rul';
assert.notEqual(source.find(file => file.path === displayPath).sha256, staged.find(file => file.path === displayPath).sha256);
assert.equal(staged.find(file => file.path === displayPath).sha256, receipt.planetLayout.assets['11-display.rul']);
assert.ok(staged.every(file => project.runtime.content.mappings.some(mapping => file.path.startsWith(mapping.from + '/'))));
const result = { format: 'oxce-mod-studio/web-content-qualification/v0.1',
  sourceFiles: source.length, stagedFiles: staged.length, archiveSha256: build.archive.sha256,
  sourceTreeSha256: snapshot.treeSha256, contentTreeSha256: build.contentTreeSha256,
  generatedDisplayPreserved: true, sourceGate: receipt.missionSourceGate,
  sourcePipelineExit: build.pipeline.exitCode, engineRuntime: 'NOT_RUN', nativeGameplay: 'NOT_RUN' };
await writeFile(resolve(root, 'content-qualification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
