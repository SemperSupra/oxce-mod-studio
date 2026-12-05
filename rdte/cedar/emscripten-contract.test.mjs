import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { emscriptenPrerequisites, validateEmscriptenBytes, FACTORY_CAPABILITY } from './emscripten-contract.mjs';
import { withEmscriptenDescriptor } from './fixtures/emscripten.mjs';

// Only the byte guard uses this empty synthetic module; actual engine execution
// and the producer's binary memory observation are separate qualification cells.
const WASM = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function fixture(bytes = WASM) {
  return withEmscriptenDescriptor({ identity: { variant: 'stock', factorySha256: 'c'.repeat(64), wasmSha256: digest(bytes) },
    factory: { url: 'openxcom.mjs', sha256: 'c'.repeat(64), size: 12 },
    wasm: { url: 'openxcom.wasm', sha256: digest(bytes), size: bytes.length } });
}

test('descriptor projects the existing host interface without inventing feature or memory readiness', () => {
  const engine = fixture(), before = JSON.stringify(engine);
  assert.deepEqual(emscriptenPrerequisites(engine), ['browser', 'wasm', FACTORY_CAPABILITY]);
  assert.equal(engine.identity.emscriptenBuild.observed.featureInventory, 'unknown');
  assert.equal(JSON.stringify(engine), before);
});

test('unsupported compiler, interface, memory and output modes are refused', () => {
  const mutations = [
    d => { d.schema = 'oxce-emscripten/v2'; },
    d => { d.derivation.artifactRebuilt = true; },
    d => { d.producer.platformBuildCommit = 'f'.repeat(40); },
    d => { d.toolchain.version = '7.0.1'; },
    d => { d.interface.factory = 'instance'; },
    d => { d.interface.filesystem = 'generated-data-loader'; },
    d => { d.interface.jsExports.pop(); },
    d => { d.interface.incoming.push('worker'); },
    d => { d.interface.lifecycle.noInitialRun = false; },
    d => { d.settings.pthreads = true; },
    d => { d.settings.sideModule = true; },
    d => { d.settings.unrecognizedFeature = true; },
    d => { d.observed.memory.shared = true; },
    d => { d.observed.memory.addressBits = 64; },
    d => { d.observed.memory.initialPages = 2048; },
    d => { d.observed.featureInventory = 'mvp-only'; },
    d => { d.outputs.companions.push({ path: 'worker.mjs' }); },
    d => { d.outputs.factory.sha256 = 'f'.repeat(64); },
    d => { d.outputs.wasm.path = 'wrong.wasm'; },
    d => { d.outputs.resourceTreeSha256 = 'f'.repeat(64); },
    d => { d.prerequisites.push('wasm.simd'); },
    d => { d.beforeImport = []; },
  ];
  for (const mutate of mutations) {
    const engine = fixture(); mutate(engine.identity.emscriptenBuild);
    assert.throws(() => emscriptenPrerequisites(engine), { code: 'EMSCRIPTEN_CONTRACT' }, String(mutate));
  }
});

test('complete exact Wasm validates; truncated, changed and rehashed-invalid bytes cannot reach import', async () => {
  const engine = fixture();
  assert.deepEqual(await validateEmscriptenBytes(engine, WASM), { wasmSha256: engine.wasm.sha256, bytes: 8, exactWasmValidated: true });
  await assert.rejects(validateEmscriptenBytes(engine, WASM.slice(1)), { code: 'EMSCRIPTEN_CONTRACT' });
  const changed = WASM.slice(); changed[0] = 1;
  await assert.rejects(validateEmscriptenBytes(engine, changed), /bytes differ/);
  await assert.rejects(validateEmscriptenBytes(fixture(changed), changed), /cannot validate/);
});
