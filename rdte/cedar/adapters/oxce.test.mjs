import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { projectOXCE } from './oxce-producer.mjs';
import { planOXCE, assertOXCEBindings } from './oxce.mjs';
import * as runtimeAdapter from './oxce.mjs';
import { FACTORY_CAPABILITY } from '../emscripten-contract.mjs';
import { withEmscriptenDescriptor } from '../fixtures/emscripten.mjs';

// Small independent contract controls; actual engine evidence is a separate job.
function fixture() {
  const files = [];
  const file = (url, content = url) => { const entry = { url, sha256: createHash('sha256').update(content).digest('hex'), size: Buffer.byteLength(content) }; files.push(entry); return entry; };
  const sourceSnapshot = file('content/source.json'), gameBuild = file('content/build.json');
  const sourceFile = file('content/source.bin'), gameFile = file('content/game.bin'), pipeline = file('content/receipt.json');
  const source = { files: [{ ...sourceFile, url: 'source.bin' }] };
  const build = { files: [{ ...gameFile, url: 'game.bin' }, { ...gameFile, url: 'game.bin' }], pipelineReceipt: { ...pipeline, url: 'receipt.json' } };
  const shell = ['index.html', 'app.mjs'].map(name => file(name).url);
  const workspaceAdapter = [file('workspace/index.mjs')], published = [], engines = {};
  for (const id of ['stock', 'modlab']) {
    const root = `engines/${id}/`, manifest = file(root + 'entry.json');
    const factory = file(root + 'engine.mjs'), wasm = file(root + 'engine.wasm');
    const a = file(root + 'data/a b.dat', 'same bytes'), b = file(root + 'data/ภาษาไทย.dat', 'same bytes');
    const relative = entry => ({ ...entry, url: entry.url.slice(root.length) });
    published.push({ id, manifest });
    engines[id] = withEmscriptenDescriptor({ identity: { variant: id, factorySha256: factory.sha256, wasmSha256: wasm.sha256 }, factory: relative(factory), wasm: relative(wasm), resources: [relative(a), relative(b)] });
  }
  return { releaseId: 'fixture.r1', release: { format: 'oxce-workshop/release/v1', sourceSnapshot, gameBuild, workspaceAdapter, engines: published },
    index: { format: 'oxce-workshop/precache/v1', files }, source, build, engines, shell };
}
const options = (mode = 'play', engineId = 'stock') => ({ mode, engineId, host: ['browser', 'wasm', FACTORY_CAPABILITY],
  admittedProfiles: ['oxce.stock.play', 'oxce.modlab.debug', 'oxce.modlab.validate'], admittedRelease: 'fixture.r1' });

test('ordinary OXCE metadata retains aliases, excludes other engine and binds exact host mode', () => {
  const input = fixture(), manifest = projectOXCE(input), plan = planOXCE(manifest, options());
  assert.ok(plan.artifacts.some(file => file.url.endsWith('a b.dat')));
  assert.ok(plan.artifacts.some(file => file.url.endsWith('ภาษาไทย.dat')));
  assert.ok(plan.artifacts.every(file => !file.url.startsWith('engines/modlab/')));
  assert.ok(plan.materializedBytes > plan.uniqueBytes);
  assert.equal(assertOXCEBindings(plan, { ...input, engineId: 'stock', mode: 'play', engine: input.engines.stock }), true);
  assert.throws(() => assertOXCEBindings(plan, { ...input, engineId: 'stock', mode: 'debug', engine: input.engines.stock }), { code: 'OXCE_CONTRACT' });
});

test('stock gameplay cannot substitute ModLab and changed release cannot inherit admission', () => {
  const manifest = projectOXCE(fixture());
  assert.throws(() => planOXCE(manifest, options('play', 'modlab')), { code: 'OXCE_CONTRACT' });
  assert.throws(() => planOXCE({ ...manifest, release: 'fixture.r2' }, options()), { code: 'ADMISSION' });
});

test('missing files and mismatched engine/glue identities refuse preparation', () => {
  const input = fixture();
  input.engines.stock.identity.wasmSha256 = 'f'.repeat(64);
  assert.throws(() => projectOXCE(input), { code: 'OXCE_CONTRACT' });
  const absent = fixture(); absent.index.files = absent.index.files.filter(file => !file.url.endsWith('/engine.wasm'));
  assert.throws(() => projectOXCE(absent), { code: 'OXCE_CONTRACT' });
  const drift = fixture(), plan = planOXCE(projectOXCE(drift), options());
  drift.build.files[0].sha256 = 'e'.repeat(64);
  assert.throws(() => assertOXCEBindings(plan, { ...drift, engineId: 'stock', mode: 'play', engine: drift.engines.stock }), { code: 'OXCE_CONTRACT' });
});

test('producer interface prerequisites gate planning and loaded metadata is checked again', () => {
  const input = fixture(), manifest = projectOXCE(input);
  assert.throws(() => planOXCE(manifest, { ...options(), host: ['browser', 'wasm'] }), { code: 'CAPABILITY' });
  const plan = planOXCE(manifest, options());
  assert.ok(plan.requires.includes(FACTORY_CAPABILITY));
  assert.throws(() => assertOXCEBindings({ ...plan, requires: ['browser', 'wasm'] },
    { ...input, engineId: 'stock', mode: 'play', engine: input.engines.stock }), { code: 'OXCE_CONTRACT' });
  input.engines.stock.identity.emscriptenBuild.interface.factory = 'instance';
  assert.throws(() => assertOXCEBindings(plan, { ...input, engineId: 'stock', mode: 'play', engine: input.engines.stock }),
    { code: 'EMSCRIPTEN_CONTRACT' });
});

test('missing or malformed descriptors never fall back to a legacy assumed engine', () => {
  for (const change of [engine => delete engine.identity.emscriptenBuild,
    engine => { engine.identity.emscriptenBuild.prerequisites = ['browser', 'wasm']; },
    engine => { engine.identity.emscriptenBuild.settings.pthreads = true; }]) {
    const input = fixture(); change(input.engines.stock);
    assert.throws(() => projectOXCE(input), { code: 'EMSCRIPTEN_CONTRACT' });
  }
});

test('CDRE runtime adapter cannot expose the build-side Blueprint projector', () => {
  assert.equal(Object.hasOwn(runtimeAdapter, 'projectOXCE'), false);
  assert.equal(typeof projectOXCE, 'function');
});
