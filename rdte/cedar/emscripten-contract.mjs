// Bounded consumer of the audited OXCE Emscripten producer descriptor.
// This does not classify arbitrary Wasm or qualify a future compiler profile.
export const FACTORY_CAPABILITY = 'oxce.es-factory.prepared-files.v1';
const RECIPE = '6af5a0122602d2ed2816d5b5c05a5111494977a2';
const COMPILER = 'b7dc6e5747465580df5984e723b9d1f10d8e804b';
const UPSTREAM = '668880bb756852f0734cfe92e438e400080a2f4d';
const PRODUCER_MANIFESTS = Object.freeze({
  stock: '802b6d685e4802ab6ee5f5b3dc32db011b5d050cc1286247b222b49452ab64a7',
  modlab: 'bf080c8286b1357507beae3a735390d47e3ba9960ad45f2f59db966fb1bf2fc3',
});
const EXPORTS = ['FS', 'callMain', 'ENV'];
const INCOMING = ['canvas', 'wasmBinary', 'locateFile', 'noInitialRun', 'print', 'printErr', 'preRun', 'onExit', 'onAbort'];
const PREREQUISITES = ['browser', 'wasm', FACTORY_CAPABILITY];
const HASH = /^[a-f0-9]{64}$/;
const fail = message => { throw Object.assign(new Error(message), { code: 'EMSCRIPTEN_CONTRACT' }); };
const requireValue = (ok, message) => { if (!ok) fail(message); };
const members = (actual, expected) => Array.isArray(actual) && actual.length === expected.length &&
  new Set(actual).size === actual.length && expected.every(item => actual.includes(item));
function keys(value, expected, label) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value) &&
    members(Object.keys(value), expected), `Unsupported ${label} fields`);
}
function fields(actual, expected, label) {
  keys(actual, Object.keys(expected), label);
  for (const [key, value] of Object.entries(expected)) requireValue(actual[key] === value, `Unsupported ${label}.${key}`);
}

/** Fail closed on missing descriptors; historical packages must be explicitly derived. */
export function emscriptenPrerequisites(engine) {
  const identity = engine?.identity, descriptor = identity?.emscriptenBuild;
  keys(descriptor, ['schema', 'derivation', 'producer', 'toolchain', 'interface', 'settings', 'observed', 'outputs', 'prerequisites', 'beforeImport'], 'Emscripten descriptor');
  requireValue(descriptor.schema === 'oxce-emscripten/v1', 'Unsupported Emscripten descriptor schema');
  fields(descriptor.derivation, { method: 'audited-existing-artifact/v1', producerManifestSha256: identity.producerManifestSha256,
    recipeCommit: RECIPE, artifactRebuilt: false }, 'derivation');
  requireValue(HASH.test(descriptor.derivation.producerManifestSha256), 'Missing producer manifest identity');
  requireValue(descriptor.derivation.producerManifestSha256 === PRODUCER_MANIFESTS[identity.variant],
    'Producer manifest is outside the two audited artifacts');
  fields(descriptor.producer, { platformBuildCommit: RECIPE, upstreamCommit: UPSTREAM, variant: identity.variant }, 'producer');
  requireValue(['stock', 'modlab'].includes(identity.variant) && identity.platformBuild?.commit === RECIPE &&
    identity.platformBuild?.adapter === 'sdl12-static-native-sdl2-asyncify-charconv' &&
    identity.platformBuild?.emscripten === '4.0.10' && identity.platformBuild?.gameplayChanges === false &&
    identity.upstream?.commit === UPSTREAM, 'Producer identity differs from the audited build recipe');
  fields(descriptor.toolchain, { name: 'emscripten', version: '4.0.10', sourceCommit: COMPILER }, 'toolchain');
  keys(descriptor.interface, ['factory', 'filesystem', 'incoming', 'jsExports', 'lifecycle'], 'interface');
  requireValue(descriptor.interface.factory === 'async-es-module-factory' && descriptor.interface.filesystem === 'prepared-files', 'Unsupported factory or filesystem interface');
  requireValue(members(descriptor.interface.incoming, INCOMING) && members(descriptor.interface.jsExports, EXPORTS) &&
    members(identity.exports, EXPORTS), 'Missing or unsupported JavaScript runtime interface');
  fields(descriptor.interface.lifecycle, { noInitialRun: true, exitRuntime: true, completion: 'onExit-or-onAbort' }, 'interface.lifecycle');
  requireValue(identity.lifecycle?.noInitialRun === true && identity.lifecycle?.exitRuntime === true &&
    identity.lifecycle?.completion === 'onExit or onAbort; initial Asyncify callMain return is not completion', 'Producer lifecycle differs from the host contract');
  fields(descriptor.settings, { evidence: 'audited-recipe', optimization: 'O2', lto: false, assertions: true, asyncify: true,
    memoryGrowth: false, pthreads: false, simd: 'not-inferred', mainModule: false, sideModule: false, splitModule: false }, 'settings');
  keys(descriptor.observed, ['memory', 'featureInventory', 'targetFeaturesSection'], 'observed');
  fields(descriptor.observed.memory, { imported: false, addressBits: 32, shared: false, initialPages: 4096, maximumPages: 4096 }, 'observed.memory');
  requireValue(descriptor.observed.featureInventory === 'unknown' && descriptor.observed.targetFeaturesSection === false,
    'Unsupported feature evidence; absent metadata is not an MVP-only claim');
  keys(descriptor.outputs, ['factory', 'wasm', 'companions', 'resourceTreeSha256'], 'outputs');
  for (const role of ['factory', 'wasm']) {
    const output = descriptor.outputs[role], reference = engine[role];
    fields(output, { path: reference?.url, sha256: reference?.sha256, size: reference?.size }, `outputs.${role}`);
    requireValue(HASH.test(output.sha256) && Number.isSafeInteger(output.size) && output.size > 0 &&
      output.sha256 === identity[`${role}Sha256`], `Conflicting ${role} output identity`);
  }
  requireValue(Array.isArray(descriptor.outputs.companions) && descriptor.outputs.companions.length === 0,
    'Workers, generated data loaders and side modules are not admitted');
  requireValue(HASH.test(descriptor.outputs.resourceTreeSha256) &&
    descriptor.outputs.resourceTreeSha256 === (identity.producerResourceTreeSha256 ?? identity.resourceTreeSha256), 'Conflicting producer resource tree');
  requireValue(members(descriptor.prerequisites, PREREQUISITES) && members(descriptor.beforeImport, ['validate-exact-wasm-bytes']),
    'Unsupported Emscripten prerequisites or pre-import checks');
  return [...PREREQUISITES];
}

/** Validate verified, complete bytes before importing even the JavaScript factory. */
export async function validateEmscriptenBytes(engine, bytes) {
  emscriptenPrerequisites(engine);
  const data = bytes instanceof Uint8Array ? bytes : bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : null;
  requireValue(data && data.byteLength === engine.wasm.size, 'Wasm byte length differs from the descriptor');
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(value => value.toString(16).padStart(2, '0')).join('');
  requireValue(digest === engine.wasm.sha256, 'Wasm bytes differ from the descriptor');
  let valid = false;
  try { valid = WebAssembly.validate(data); } catch {}
  requireValue(valid, 'This host cannot validate the exact required Wasm binary');
  return { wasmSha256: digest, bytes: data.byteLength, exactWasmValidated: true };
}
