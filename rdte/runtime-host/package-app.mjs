/* SPDX-License-Identifier: GPL-3.0-or-later
 * Assemble only measured engine/content/adapter artifacts into a static PWA.
 */
import { createCedarDelivery } from './cedar-delivery.mjs';
import { adapterFiles, hostFiles } from './package-shell.mjs';
import { readFile, writeFile, mkdir, realpath, lstat, readdir } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, verifyFiles, fileTreeHash, relativePath, readProject, prepareRuntime, engineResourceTreeIdentity } from './runtime-host.mjs';

if (process.argv.length !== 3) throw new Error('usage: node package-app.mjs CONFIG_JSON');
const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
const sourceDir = await realpath(fileURLToPath(new URL('./', import.meta.url)));
const contentDir = await realpath(config.contentDirectory);
const workspaceDir = await realpath(config.workspaceAdapterDirectory);
const out = resolve(config.outputDirectory);
await mkdir(out); // never overwrite an older release or an incomplete candidate
const emitted = new Map();
const sourceDownloads = [];
async function safeRead(root, name) {
  relativePath(name);
  const path = resolve(root, name), actual = await realpath(path);
  if (actual !== path || !actual.startsWith(root + sep) || !(await lstat(path)).isFile()) throw new Error(`Not an ordinary contained file: ${name}`);
  return new Uint8Array(await readFile(path));
}
async function emit(name, bytes, { offline = true, onDemand } = {}) {
  relativePath(name);
  const digest = await sha256(bytes);
  const previous = emitted.get(name);
  if (previous && previous.sha256 !== digest) throw new Error(`Conflicting release path: ${name}`);
  if (!previous) {
    const target = resolve(out, name); await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes, { flag: 'wx' });
    emitted.set(name, { url: name, sha256: digest, size: bytes.length, offline, ...(onDemand ? { onDemand } : {}) });
  }
  return emitted.get(name);
}
async function emitJSON(name, value) { return emit(name, new TextEncoder().encode(JSON.stringify(value, null, 2) + '\n')); }
async function emitDownload(name, bytes, label) {
  relativePath(name);
  const result = { name: name.split('/').at(-1), label, size: bytes.length, sha256: await sha256(bytes) };
  const chunkSize = 12 * 1024 * 1024;
  if (bytes.length <= 20 * 1024 * 1024) return { ...result, ...await emit(name, bytes, { offline: false }) };
  result.parts = [];
  for (let offset = 0, index = 0; offset < bytes.length; offset += chunkSize, index++) {
    result.parts.push(await emit(`${name}.parts/${String(index).padStart(4, '0')}.bin`, bytes.slice(offset, offset + chunkSize), { offline: false }));
  }
  await emitJSON(`${name}.download.json`, result);
  return result;
}
async function readJSON(root, name) { return JSON.parse(new TextDecoder().decode(await safeRead(root, name))); }
// Source files may contain complete HTML as authoring data. Give opaque project
// bytes an explicit binary media type instead of letting a host sniff them as a
// page and inject preview markup. The underlying source and build hashes stay
// unchanged; only these transport URLs differ from the build artifact.
function binaryReference(entry) { return { ...entry, url: `objects/${entry.sha256}.bin` }; }
async function contentFiles(entries) {
  const files = [];
  for (const entry of entries) {
    if (entry.url !== `objects/${entry.sha256}`) throw new Error('Unexpected game object path');
    const bytes = await safeRead(contentDir, entry.url);
    files.push({ ...entry, bytes }); await emit(`content/${binaryReference(entry).url}`, bytes, { offline: false, onDemand: 'content' });
  }
  return verifyFiles(files);
}
const snapshot = await readJSON(contentDir, 'source-snapshot.json');
const build = await readJSON(contentDir, 'game-build.json');
const sourceFiles = await contentFiles(snapshot.files), stagedFiles = await contentFiles(build.files);
if (await fileTreeHash(sourceFiles) !== snapshot.treeSha256 || await fileTreeHash(stagedFiles) !== build.contentTreeSha256) throw new Error('Content tree mismatch');
const project = readProject(sourceFiles.find(file => file.path === 'modstudio.project.json').bytes);
const receipt = await safeRead(contentDir, build.pipelineReceipt.url);
if (await sha256(receipt) !== build.pipelineReceipt.sha256) throw new Error('Pipeline receipt mismatch');
await emit(`content/${binaryReference(build.pipelineReceipt).url}`, receipt, { offline: false, onDemand: 'content' });
const sourceEntry = await emitJSON('content/source-snapshot.json', { ...snapshot, files: snapshot.files.map(binaryReference) });
const buildEntry = await emitJSON('content/game-build.json', { ...build, files: build.files.map(binaryReference), pipelineReceipt: binaryReference(build.pipelineReceipt) });
const engines = [];
if (!Array.isArray(config.engineDirectories) || !config.engineDirectories.length) throw new Error('A real compiled engine artifact is required');
for (const directory of config.engineDirectories) {
  const root = await realpath(directory), manifestBytes = await safeRead(root, 'runtime-engine.json');
  const raw = JSON.parse(new TextDecoder().decode(manifestBytes));
  if (!['stock', 'modlab'].includes(raw.variant) || engines.some(item => item.id === raw.variant)) throw new Error('Invalid or duplicate engine variant');
  const files = [];
  for (const file of raw.files) files.push({ ...file, bytes: await safeRead(root, file.path) });
  const verified = await verifyFiles(files), byPath = new Map(verified.map(file => [file.path, file]));
  if (!byPath.has(raw.factory) || !byPath.has(raw.wasm)) throw new Error('The engine executable files are absent');
  if (byPath.get(raw.factory).sha256 !== raw.factorySha256 || byPath.get(raw.wasm).sha256 !== raw.wasmSha256) throw new Error('Engine executable identity mismatch');
  const resources = verified.filter(file => file.path.startsWith('data/'));
  const resourceIdentity = await engineResourceTreeIdentity(raw, verified);
  const { files: ignoredFiles, factory: ignoredFactory, wasm: ignoredWasm, ...producerIdentity } = raw;
  const identity = { ...producerIdentity, ...resourceIdentity, producerManifestSha256: await sha256(manifestBytes) };
  await prepareRuntime({ snapshot: { ...snapshot, files: sourceFiles }, build, pipelineReceipt: receipt,
    stagedFiles, engine: identity, engineFiles: resources, saveId: 'package-check', runId: 'package-check',
    mode: 'play', allowDiagnostic: config.allowDiagnostic === true });
  for (const file of verified) {
    if (file.path === 'corresponding-source.tar.gz') {
      const downloadName = raw.variant === 'stock' ? 'oxce-stock-corresponding-source.tar.gz' : 'oxce-modlab-corresponding-source.tar.gz';
      sourceDownloads.push(await emitDownload(
        `engines/${raw.variant}/${downloadName}`, file.bytes, raw.variant === 'stock' ? 'OXCE source' : 'ModLab source'));
    }
    else {
      if (file.bytes.length > 25 * 1024 * 1024) throw new Error(`Runtime asset exceeds the static host limit: ${file.path}`);
      await emit(`engines/${raw.variant}/${file.path}`, file.bytes, { offline: false, onDemand: `engine:${raw.variant}` });
    }
  }
  await emit(`engines/${raw.variant}/source-manifest.json`, manifestBytes);
  const reference = file => ({ url: file.path, sha256: file.sha256, size: file.bytes.length });
  let bundles;
  if (raw.bundles !== undefined) {
    if (!Array.isArray(raw.bundles) || !raw.bundles.length) throw new Error('Invalid engine bundle list');
    bundles = raw.bundles.map(bundle => {
      if (!bundle.id || !byPath.has(bundle.factory) || !byPath.has(bundle.wasm)) throw new Error('Engine bundle files are absent');
      if (byPath.get(bundle.factory).sha256 !== bundle.factorySha256 || byPath.get(bundle.wasm).sha256 !== bundle.wasmSha256) throw new Error('Engine bundle identity mismatch');
      return { id: bundle.id, asyncModel: bundle.asyncModel, factory: reference(byPath.get(bundle.factory)), wasm: reference(byPath.get(bundle.wasm)) };
    });
  }
  const entry = { identity, factory: reference(byPath.get(raw.factory)), wasm: reference(byPath.get(raw.wasm)),
    ...(bundles ? { bundles } : {}),
    resources: resources.map(file => ({ path: file.path, ...reference(file) })) };
  const manifest = await emitJSON(`engines/${raw.variant}/engine-entry.json`, entry);
  engines.push({ id: raw.variant, manifest });
}
const adapter = [];
for (const name of adapterFiles) {
  const bytes = await safeRead(workspaceDir, name);
  adapter.push(await emit(`workspace/${name}`, bytes));
}
for (const name of hostFiles) {
  await emit(name, await safeRead(sourceDir, name));
}
let studio;
if (config.studioDirectory) {
  const root = await realpath(config.studioDirectory);
  async function copyStudio(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) await copyStudio(resolve(directory, entry.name), name + '/');
      else if (entry.isFile()) await emit(`studio/${name}`, await safeRead(root, name));
      else throw new Error('Studio distribution contains a link or special file');
    }
  }
  await copyStudio(root);
  if (!emitted.has('studio/index.html')) throw new Error('Studio has no browser entry point');
  studio = { url: `studio/?project=${encodeURIComponent(project.id)}` };
}
const nativeDownloads = [];
for (const artifact of config.nativeDownloads ?? []) {
  const file = resolve(artifact.file), root = await realpath(dirname(file));
  const bytes = await safeRead(root, file.slice(root.length + 1));
  if (await sha256(bytes) !== artifact.sha256 || bytes.length > 256 * 1024 * 1024) throw new Error('Native artifact identity or size mismatch');
  nativeDownloads.push(await emitDownload(`downloads/${relativePath(artifact.name)}`, bytes, artifact.label));
}
const delivery = await createCedarDelivery([...emitted.values()], engines.map(e => e.id));
const cedarManifest = await emitJSON('cedar-delivery.json', delivery.manifest);
const release = { cedar: { manifest: cedarManifest, policy: delivery.policy }, format: 'oxce-workshop/release/v1', projectId: project.id,
  sourceSnapshot: sourceEntry, gameBuild: buildEntry, engines, workspaceAdapter: adapter,
  ...(studio ? { studio } : {}), nativeDownloads, sourceDownloads,
  qualification: { packageIntegrity: 'PASS', browserExecution: 'NOT_RUN', pwaOffline: 'NOT_RUN',
    completeGame: 'NOT_QUALIFIED', sourceGate: build.pipeline.missionSourceGate } };
await emitJSON('release.json', release);
const files = [...emitted.values()].sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
const releaseId = await sha256(new TextEncoder().encode(JSON.stringify(files)));
await writeFile(resolve(out, 'precache.json'), JSON.stringify({ format: 'oxce-workshop/precache/v1', release: releaseId, files }, null, 2) + '\n', { flag: 'wx' });
const worker = new TextDecoder().decode(await safeRead(sourceDir, 'sw.js')).replace('__RELEASE_ID__', releaseId);
await writeFile(resolve(out, 'sw.js'), worker, { flag: 'wx' });
console.log(JSON.stringify({ releaseId, outputFiles: files.length + 2, engines: engines.map(x => x.id),
  project: project.id, sourceGate: build.pipeline.missionSourceGate, browserExecution: 'NOT_RUN' }, null, 2));
