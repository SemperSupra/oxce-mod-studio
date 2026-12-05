// Synthetic contract fixture; never a compiled-engine or release qualification.
export function withEmscriptenDescriptor(engine) {
  const identity = engine.identity;
  Object.assign(identity, {
    platformBuild: { commit: '6af5a0122602d2ed2816d5b5c05a5111494977a2', adapter: 'sdl12-static-native-sdl2-asyncify-charconv', emscripten: '4.0.10', gameplayChanges: false },
    upstream: { commit: '668880bb756852f0734cfe92e438e400080a2f4d' },
    producerManifestSha256: identity.variant === 'stock' ? '802b6d685e4802ab6ee5f5b3dc32db011b5d050cc1286247b222b49452ab64a7' :
      'bf080c8286b1357507beae3a735390d47e3ba9960ad45f2f59db966fb1bf2fc3',
    resourceTreeSha256: 'b'.repeat(64), exports: ['FS', 'callMain', 'ENV'],
    lifecycle: { noInitialRun: true, exitRuntime: true, completion: 'onExit or onAbort; initial Asyncify callMain return is not completion' },
  });
  const output = role => ({ path: engine[role].url, sha256: engine[role].sha256, size: engine[role].size });
  identity.emscriptenBuild = {
    schema: 'oxce-emscripten/v1',
    derivation: { method: 'audited-existing-artifact/v1', producerManifestSha256: identity.producerManifestSha256,
      recipeCommit: identity.platformBuild.commit, artifactRebuilt: false },
    producer: { platformBuildCommit: identity.platformBuild.commit, upstreamCommit: identity.upstream.commit, variant: identity.variant },
    toolchain: { name: 'emscripten', version: '4.0.10', sourceCommit: 'b7dc6e5747465580df5984e723b9d1f10d8e804b' },
    interface: { factory: 'async-es-module-factory', filesystem: 'prepared-files',
      incoming: ['canvas', 'wasmBinary', 'locateFile', 'noInitialRun', 'print', 'printErr', 'preRun', 'onExit', 'onAbort'],
      jsExports: ['FS', 'callMain', 'ENV'], lifecycle: { noInitialRun: true, exitRuntime: true, completion: 'onExit-or-onAbort' } },
    settings: { evidence: 'audited-recipe', optimization: 'O2', lto: false, assertions: true, asyncify: true,
      memoryGrowth: false, pthreads: false, simd: 'not-inferred', mainModule: false, sideModule: false, splitModule: false },
    observed: { memory: { imported: false, addressBits: 32, shared: false, initialPages: 4096, maximumPages: 4096 },
      featureInventory: 'unknown', targetFeaturesSection: false },
    outputs: { factory: output('factory'), wasm: output('wasm'), companions: [], resourceTreeSha256: identity.resourceTreeSha256 },
    prerequisites: ['browser', 'wasm', 'oxce.es-factory.prepared-files.v1'], beforeImport: ['validate-exact-wasm-bytes'],
  };
  return engine;
}
