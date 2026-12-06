// Apply Cedar only to an already verified disposable progressive workshop assembly.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, realpath, lstat } from 'node:fs/promises';
import { resolve as resolvePath, dirname, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { projectOXCE } from './adapters/oxce-producer.mjs';
import { planOXCE } from './adapters/oxce.mjs';
import { FACTORY_CAPABILITY, emscriptenPrerequisites } from './emscripten-contract.mjs';

const [directory, evidenceDirectory] = process.argv.slice(2);
if (!directory || !evidenceDirectory) throw new Error('usage: node install-oxce.mjs ASSEMBLED_WORKSHOP EVIDENCE_DIRECTORY');
const root = await realpath(directory), own = fileURLToPath(new URL('./', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function bytes(path) {
  const file = resolvePath(root, path);
  assert.ok(file.startsWith(root + sep) && await realpath(file) === file && (await lstat(file)).isFile(), path);
  return readFile(file);
}
const json = async path => JSON.parse((await bytes(path)).toString());
const index = await json('precache.json'), release = await json('release.json');
assert.equal(hash(JSON.stringify(index.files)), index.release);
const originalRelease = index.release, inventory = new Map(index.files.map(file => [file.url, file]));
assert.equal(inventory.size, index.files.length);
for (const file of index.files) {
  const actual = await bytes(file.url);
  assert.equal(actual.length, file.size, file.url); assert.equal(hash(actual), file.sha256, file.url);
}
const app = (await bytes('app.mjs')).toString();
function replaceOnce(text, before, after) { assert.equal(text.split(before).length, 2, before); return text.replace(before, after); }
let patched = "import { initializeCedar, selectCedar, bindCedarEngine, validateCedarWasm, preparedCedar, observedCedar } from './cedar/browser.mjs';\n" + app;
patched = replaceOnce(patched, '    const entry = release.engines.find(item => item.id === engineId);',
  '    const cedarPlan = await selectCedar({ release, source: sourceManifest, build, engineId, mode });\n    const entry = release.engines.find(item => item.id === engineId);');
patched = replaceOnce(patched, '    const engine = await checkedJSON(entry.manifest);',
  '    const engine = await checkedJSON(entry.manifest);\n    bindCedarEngine(cedarPlan, { release, source: sourceManifest, build, engineId, mode, engine });');
patched = replaceOnce(patched, '    const factory = await loadEngineFactory({ bytes: factoryBytes, expectedSha256: engine.identity.factorySha256 });',
  '    await validateCedarWasm(cedarPlan, { release, source: sourceManifest, build, engineId, mode, engine }, wasmBinary);\n    const factory = await loadEngineFactory({ bytes: factoryBytes, expectedSha256: engine.identity.factorySha256 });');
patched = replaceOnce(patched, '    session = await createRuntimeSession({ factory, prepared: activePrepared, canvas:',
  '    preparedCedar(activePrepared.receipt);\n    session = await createRuntimeSession({ factory, prepared: activePrepared, canvas:');
patched = replaceOnce(patched, '      onState: state => {', '      onState: state => {\n        observedCedar(state);');
patched = replaceOnce(patched, "  } catch (error) { finalizing = false; status('The project could not be started.'); showError(error); }",
  "  } catch (error) { observedCedar('failed'); finalizing = false; status('The project could not be started.'); showError(error); }");
patched = replaceOnce(patched, '  sourceManifest = await checkedJSON(release.sourceSnapshot);',
  '  await initializeCedar();\n  sourceManifest = await checkedJSON(release.sourceSnapshot);');
async function emit(path, content) {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const target = resolvePath(root, path); assert.ok(target.startsWith(root + sep));
  await mkdir(dirname(target), { recursive: true }); await writeFile(target, data);
  inventory.set(path, { url: path, sha256: hash(data), size: data.length, offline: true });
}
await emit('app.mjs', patched);
// Only the CDRE runtime closure is emitted; build-side Blueprint projection stays here.
const modules = ['core.mjs', 'adapters/oxce.mjs', 'emscripten-contract.mjs', 'browser.mjs'];
for (const name of modules) await emit(`cedar/${name}`, await readFile(resolvePath(own, name)));
const source = await json(release.sourceSnapshot.url), build = await json(release.gameBuild.url), engines = {};
const descriptors = {};
for (const entry of release.engines) {
  const engine = await json(entry.manifest.url);
  const descriptor = JSON.parse(execFileSync('python3', [resolvePath(own, 'describe-emscripten.py'),
    dirname(resolvePath(root, entry.manifest.url))], { encoding: 'utf8', maxBuffer: 1024 * 1024 }));
  // Original producer manifest and compiled bytes remain untouched. Only this
  // release's host projection gains the separately identified derivation.
  engine.identity.emscriptenBuild = descriptor;
  emscriptenPrerequisites(engine);
  await emit(entry.manifest.url, JSON.stringify(engine, null, 2) + '\n');
  const { offline, ...reference } = inventory.get(entry.manifest.url);
  entry.manifest = reference;
  engines[entry.id] = engine; descriptors[entry.id] = descriptor;
}
await emit('release.json', JSON.stringify(release, null, 2) + '\n');
const shell = ['index.html', 'app.mjs', 'styles.css', 'icon.svg', 'manifest.webmanifest', 'runtime-host.mjs', 'release.json',
  ...modules.map(name => `cedar/${name}`)];
const sortedFiles = () => [...inventory.values()].sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
// The catalog describes the payload inventory. It is control metadata outside its
// own closure; the final existing service-worker index pins the catalog itself.
const payloadIndex = { format: index.format, files: sortedFiles() };
payloadIndex.release = hash(JSON.stringify(payloadIndex.files));
const admittedProfiles = ['oxce.stock.play', 'oxce.modlab.debug', 'oxce.modlab.validate'];
const plans = [], catalogs = {};
for (const entry of release.engines) {
  const manifest = projectOXCE({ releaseId: payloadIndex.release, release: { ...release, engines: [entry] },
    index: payloadIndex, source, build, engines, shell });
  for (const profile of admittedProfiles.filter(id => id.startsWith(`oxce.${entry.id}.`))) {
    const [, engineId, mode] = profile.split('.');
    plans.push(planOXCE(manifest, { mode, engineId, host: ['browser', 'wasm', FACTORY_CAPABILITY], admittedProfiles, admittedRelease: payloadIndex.release }));
  }
  const path = `cedar-${entry.id}.json`;
  await emit(path, JSON.stringify(manifest) + '\n');
  const { offline, ...descriptor } = inventory.get(path); catalogs[entry.id] = descriptor;
}
const stockPlan = plans.find(plan => plan.profile === 'oxce.stock.play');
assert.ok(stockPlan && stockPlan.artifacts.every(file => !file.url.startsWith('engines/modlab/') && !file.url.startsWith('studio/')));
assert.ok(plans.filter(plan => plan.job !== 'oxce.play').every(plan => plan.artifacts.every(file => !file.url.startsWith('engines/stock/'))));
const policy = { format: 'cedar-oxce/rdte-v1', scope: 'rdte', release: payloadIndex.release, admittedProfiles, catalogs,
  explanation: 'Explicit measured stock/ModLab inputs selected for this experiment; no production-release admission.' };
await emit('cedar-policy.json', JSON.stringify(policy) + '\n');
const finalIndex = { ...index, files: sortedFiles() };
finalIndex.release = hash(JSON.stringify(finalIndex.files));
await writeFile(resolvePath(root, 'precache.json'), JSON.stringify(finalIndex, null, 2) + '\n');
const sourcePath = release.sourceSnapshot.url, buildPath = release.gameBuild.url;
const under = (parent, entry) => parent.slice(0, parent.lastIndexOf('/') + 1) + entry.url;
const boot = [...new Set([...shell, 'cedar-policy.json', ...release.workspaceAdapter.map(file => file.url), sourcePath, buildPath,
  under(buildPath, build.pipelineReceipt), ...source.files.map(file => under(sourcePath, file))])].sort();
assert.ok(boot.every(path => inventory.has(path) && !path.startsWith('engines/')));
const workerTemplate = await readFile(new URL('../progressive-delivery/shell-worker.js', import.meta.url), 'utf8');
let worker = replaceOnce(workerTemplate, '__RELEASE_ID__', finalIndex.release);
worker = replaceOnce(worker, '__BOOT_MANIFEST__', JSON.stringify(boot));
await writeFile(resolvePath(root, 'sw.js'), worker);
const result = { scope: 'CEDAR_OXCE_ASSEMBLY', originalRelease, payloadRelease: payloadIndex.release, finalRelease: finalIndex.release,
  coreBytes: inventory.get('cedar/core.mjs').size, policyBytes: inventory.get('cedar-policy.json').size,
  deferredCatalogs: catalogs, emscriptenDescriptors: descriptors,
  bootFiles: boot.length, sourceGate: build.pipeline.missionSourceGate, productionUpdater: 'NOT_IMPLEMENTED',
  plans: plans.map(({ artifacts, ...plan }) => ({ ...plan, artifactCount: artifacts.length, urls: artifacts.map(file => file.url) })) };
await mkdir(evidenceDirectory, { recursive: true });
await writeFile(resolvePath(evidenceDirectory, 'cedar-assembly.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ ...result, plans: result.plans.map(({ urls, ...plan }) => plan) }, null, 2));
