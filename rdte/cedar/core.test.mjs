import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CedarError, LIMITS, resolve} from './core.mjs';

const artifact = (id, url, digit, size) => ({id, url, sha256: digit.repeat(64), size});

function fixture() {
  return {
    schema: 1,
    release: 'fixture:release-1',
    artifacts: [
      artifact('shell', 'app.mjs', 'a', 2),
      artifact('data', 'data/game.bin', 'b', 3),
      artifact('common', 'common/runtime.mjs', 'c', 5),
      {...artifact('scalar', 'stock/engine.wasm', 'd', 8), mediaType: 'application/wasm'},
      artifact('alias', 'debug/engine.wasm', 'd', 8),
      artifact('simd', 'stock/simd.wasm', 'e', 9),
      artifact('debug', 'modlab/engine.wasm', 'f', 10),
    ],
    components: [
      {id: 'shell', requires: [], artifacts: ['shell']},
      {id: 'data', requires: ['shell'], artifacts: ['data']},
      {id: 'common', requires: ['shell'], artifacts: ['common']},
      {id: 'scalar', requires: ['data', 'common'], artifacts: ['scalar', 'alias']},
      {id: 'simd', requires: ['data', 'common'], artifacts: ['simd']},
      {id: 'debug', requires: ['data', 'common'], artifacts: ['debug']},
    ],
    profiles: [
      {id: 'stock:simd', job: 'play', requires: ['wasm', 'wasm:simd'], roots: ['simd']},
      {id: 'stock:scalar', job: 'play', requires: ['wasm'], roots: ['scalar']},
      {id: 'modlab:debug', job: 'debug', requires: ['wasm'], roots: ['debug']},
      {id: 'launcher', job: 'launch', requires: [], roots: ['shell']},
    ],
  };
}

const options = overrides => ({
  job: 'play',
  host: ['wasm'],
  admittedRelease: 'fixture:release-1',
  admittedProfiles: ['stock:simd', 'stock:scalar', 'modlab:debug', 'launcher'],
  ...overrides,
});

const fails = (fn, code) => assert.throws(fn, error => error instanceof CedarError && error.code === code);

test('job closure excludes unused engines; exact aliases survive shared dependency and digest deduplication', () => {
  const plan = resolve(fixture(), options());
  assert.equal(plan.profile, 'stock:scalar');
  assert.deepEqual(plan.components, ['shell', 'data', 'common', 'scalar']);
  assert.deepEqual(plan.artifacts.map(entry => entry.url), [
    'app.mjs', 'data/game.bin', 'common/runtime.mjs', 'stock/engine.wasm', 'debug/engine.wasm',
  ]);
  assert.equal(plan.uniqueBytes, 18);
  assert.equal(plan.materializedBytes, 26);
  const launch = resolve(fixture(), options({job: 'launch', host: []}));
  assert.deepEqual(launch.artifacts.map(entry => entry.id), ['shell']);
  assert.equal(launch.uniqueBytes, 2);
});

test('publisher preference applies only among admitted compatible profiles; explicit choice never substitutes', () => {
  const manifest = fixture();
  const capable = options({host: ['wasm', 'wasm:simd']});
  assert.equal(resolve(manifest, capable).profile, 'stock:simd');
  assert.equal(resolve(manifest, {...capable, admittedProfiles: ['stock:scalar']}).profile, 'stock:scalar');
  assert.equal(resolve(manifest, {...capable, profile: 'stock:scalar'}).profile, 'stock:scalar');
  fails(() => resolve(manifest, options({profile: 'stock:simd'})), 'CAPABILITY');
  fails(() => resolve(manifest, {...capable, profile: 'stock:simd', admittedProfiles: ['stock:scalar']}), 'ADMISSION');
  fails(() => resolve(manifest, options({profile: 'modlab:debug'})), 'PROFILE');
  fails(() => resolve(manifest, options({profile: 'absent'})), 'PROFILE');
  fails(() => resolve(manifest, options({admittedProfiles: []})), 'PROFILE');
  fails(() => resolve(manifest, options({host: ['WASM']})), 'PROFILE');
  fails(() => resolve(manifest, options({job: 'absent'})), 'PROFILE');
});

test('profile admission is bound to the exact separately admitted release identity', () => {
  const manifest = fixture();
  fails(() => resolve(manifest, options({admittedRelease: undefined})), 'ADMISSION');
  fails(() => resolve(manifest, options({admittedRelease: 'fixture:release-2'})), 'ADMISSION');
  manifest.release = 'fixture:release-2';
  fails(() => resolve(manifest, options()), 'ADMISSION');
  assert.equal(resolve(manifest, options({admittedRelease: 'fixture:release-2'})).release, 'fixture:release-2');
});

test('resolved snapshot is deterministic, detached and deeply frozen without freezing caller objects', () => {
  const manifest = fixture();
  const inputOptions = options();
  const plan = resolve(manifest, inputOptions);
  assert.deepEqual(resolve(manifest, inputOptions), plan);
  assert.ok(Object.isFrozen(plan));
  for (const value of [plan.requires, plan.components, plan.artifacts, ...plan.artifacts]) {
    assert.ok(Object.isFrozen(value));
  }
  const saved = JSON.stringify(plan);
  manifest.release = 'changed';
  manifest.profiles[1].requires.push('new:requirement');
  manifest.components[3].artifacts.length = 0;
  manifest.artifacts[0].url = 'changed.mjs';
  inputOptions.host.length = 0;
  assert.equal(JSON.stringify(plan), saved);
  assert.throws(() => { plan.artifacts[0].url = 'changed.mjs'; }, TypeError);
  assert.throws(() => { plan.requires.push('new:requirement'); }, TypeError);
});

test('catalog rejects empty and duplicate artifact, component and profile identifiers', () => {
  for (const collection of ['artifacts', 'components', 'profiles']) {
    const empty = fixture();
    empty[collection][0].id = '';
    fails(() => resolve(empty, options()), 'ID');
    const duplicate = fixture();
    duplicate[collection].push({...duplicate[collection][0]});
    fails(() => resolve(duplicate, options()), 'DUPLICATE');
  }
  const repeat = fixture();
  repeat.components[3].requires.push('common');
  fails(() => resolve(repeat, options()), 'DUPLICATE');
});

test('missing closure references and reachable cycles fail before a plan can be returned', () => {
  const missingDependency = fixture();
  missingDependency.components[3].requires.push('absent');
  fails(() => resolve(missingDependency, options()), 'REFERENCE');
  const missingArtifact = fixture();
  missingArtifact.components[3].artifacts.push('absent');
  fails(() => resolve(missingArtifact, options()), 'REFERENCE');
  const missingRoot = fixture();
  missingRoot.profiles[1].roots.push('absent');
  fails(() => resolve(missingRoot, options()), 'REFERENCE');
  const cycle = fixture();
  cycle.components[0].requires.push('scalar');
  fails(() => resolve(cycle, options()), 'CYCLE');
  const self = fixture();
  self.components[3].requires.push('scalar');
  fails(() => resolve(self, options()), 'CYCLE');
});

test('URL and digest identity conflicts fail; equivalent IDs at one URL do not inflate materialized estimate', () => {
  const badURL = fixture();
  badURL.artifacts[4].url = 'app.mjs';
  fails(() => resolve(badURL, options()), 'IDENTITY');
  const badSize = fixture();
  badSize.artifacts[4].size++;
  fails(() => resolve(badSize, options()), 'IDENTITY');
  const equivalent = fixture();
  equivalent.artifacts[4].url = equivalent.artifacts[3].url;
  const plan = resolve(equivalent, options());
  assert.equal(plan.artifacts.length, 5);
  assert.equal(plan.uniqueBytes, 18);
  assert.equal(plan.materializedBytes, 18);
});

test('relative paths reject traversal and URL syntax while preserving literal spaces and Unicode filenames', () => {
  for (const path of ['', '/absolute', '//host/file', 'https://host/file', 'a/../b', './a',
    'a//b', 'a/', 'a\\b', 'a/%2e%2e/b', 'a?query', 'a#hash', 'a\nfile', ' file', 'file ']) {
    const manifest = fixture();
    manifest.artifacts[0].url = path;
    fails(() => resolve(manifest, options()), 'PATH');
  }
  const manifest = fixture();
  manifest.artifacts[0].url = 'data/Space Name/Étoile.bin';
  assert.equal(resolve(manifest, options()).artifacts[0].url, 'data/Space Name/Étoile.bin');
});

test('malformed scalar and collection values fail closed with bounded work', () => {
  fails(() => resolve(null, options()), 'SCHEMA');
  fails(() => resolve({...fixture(), schema: 2}, options()), 'SCHEMA');
  fails(() => resolve(fixture(), undefined), 'SCHEMA');
  fails(() => resolve(fixture(), {...options(), host: {wasm: true}}), 'SCHEMA');
  const missingCapability = fixture();
  missingCapability.profiles[1].requires = Array(1);
  fails(() => resolve(missingCapability, options()), 'ID');
  fails(() => resolve(fixture(), {...options(), host: Array(1)}), 'ID');
  for (const size of [-1, 0.1, NaN, Infinity, LIMITS.objectBytes + 1]) {
    const manifest = fixture();
    manifest.artifacts[0].size = size;
    fails(() => resolve(manifest, options()), 'IDENTITY');
  }
  for (const sha256 of ['a'.repeat(63), 'A'.repeat(64), 'g'.repeat(64), null]) {
    const manifest = fixture();
    manifest.artifacts[0].sha256 = sha256;
    fails(() => resolve(manifest, options()), 'IDENTITY');
  }
  const tooMany = fixture();
  tooMany.artifacts = Array(LIMITS.artifacts + 1);
  fails(() => resolve(tooMany, options()), 'LIMIT');
  const tooLong = fixture();
  tooLong.artifacts[0].url = 'a'.repeat(LIMITS.urlLength + 1);
  fails(() => resolve(tooLong, options()), 'PATH');
});

test('prototype-name identifiers are ordinary keys and a bounded deep chain avoids recursive stack dependence', () => {
  const manifest = {
    schema: 1, release: 'deep', artifacts: [],
    components: Array.from({length: LIMITS.components}, (_, i) => ({
      id: i === 0 ? 'hasOwnProperty' : `part:${i}`,
      requires: i === 0 ? [] : [i === 1 ? 'hasOwnProperty' : `part:${i - 1}`],
      artifacts: [],
    })),
    profiles: [{id: 'constructor', job: 'toString', requires: [], roots: [`part:${LIMITS.components - 1}`]}],
  };
  const plan = resolve(manifest, {job: 'toString', host: [], admittedRelease: 'deep', admittedProfiles: ['constructor']});
  assert.equal(plan.components.length, LIMITS.components);
  assert.equal(plan.components[0], 'hasOwnProperty');
  assert.equal(plan.components.at(-1), `part:${LIMITS.components - 1}`);
  assert.equal(plan.uniqueBytes, 0);
});

test('aggregate reference limit bounds dense graphs even when individual lists fit', () => {
  const count = 320;
  const manifest = {
    schema: 1, release: 'dense', artifacts: [],
    components: Array.from({length: count}, (_, i) => ({
      id: `part:${i}`, requires: Array.from({length: count}, (_, j) => `part:${j}`), artifacts: [],
    })),
    profiles: [{id: 'dense', job: 'dense', requires: [], roots: ['part:0']}],
  };
  fails(() => resolve(manifest, {job: 'dense', host: [], admittedRelease: 'dense', admittedProfiles: ['dense']}), 'LIMIT');
});
