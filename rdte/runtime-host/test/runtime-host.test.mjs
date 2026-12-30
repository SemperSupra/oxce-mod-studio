/* Contract tests only. Test doubles below are not engine or gameplay evidence. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { requireCurrentBuild, sha256, fileTreeHash, prepareRuntime, relativePath, verifyFiles,
  inspectCompileTrace, createRuntimeSession, loadEngineFactory, engineResourceTreeIdentity, offlineStatus, copySaveForResume, listNativeSaveNamespaces } from '../runtime-host.mjs';

const encode = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
async function file(path, value) { const bytes = encode(value); return { path, bytes, sha256: await sha256(bytes) }; }
const project = {
  format: 'oxce-mod-studio/project/v0.1', id: 'fixture', name: 'Transport fixture',
  repository: { origin: 'workspace', projectRoot: '.' },
  build: { artifacts: { standalone: { archive: 'candidate.zip', receipt: 'receipt.json' } } },
  runtime: { engineFamily: 'oxce', minimumExtendedVersion: '8.6', activeMaster: 'fixture',
    content: { kind: 'staged-artifact', artifact: 'standalone', mappings: [
      { from: 'data/AUTHORED', to: 'data/AUTHORED' },
      { from: 'user/mods/fixture', to: 'user/mods/fixture' }] },
    engineResourceRoots: ['data/common', 'data/standard'] },
  state: { saveNamespace: 'fixture', storage: 'outside-source', saveSelection: 'explicit-save-id' },
  resources: { retailGameDataRequired: false, allowedOrigins: ['engine-distribution', 'project-authored'] },
};
async function fixture() {
  const descriptor = await file('modstudio.project.json', project);
  const sourceFiles = [descriptor, await file('user/mods/fixture/Ruleset/display.rul', 'placeholder: raw')];
  const snapshot = { projectId: 'fixture', repository: 'https://github.com/example/transport-fixture',
    commit: 'a'.repeat(40), generation: 0, treeSha256: await fileTreeHash(sourceFiles), files: sourceFiles };
  const stagedFiles = [await file('data/AUTHORED/palette.dat', 'authored'),
    await file('user/mods/fixture/metadata.yml', 'id: fixture'),
    await file('user/mods/fixture/Ruleset/display.rul', 'planet: generated')];
  const pipelineReceipt = encode({ sourceArchiveSHA256: 'b'.repeat(64), sourceArchiveBytes: 123,
    missionSourceGate: 'BLOCKED' });
  const build = { format: 'oxce-mod-studio/runtime-content/v0.1', projectId: 'fixture',
    source: { repository: snapshot.repository, commit: snapshot.commit, generation: 0, treeSha256: snapshot.treeSha256 },
    projectSha256: descriptor.sha256, archive: { sha256: 'b'.repeat(64), size: 123 },
    pipeline: { receiptSha256: await sha256(pipelineReceipt), exitCode: 3, missionSourceGate: 'BLOCKED' },
    contentTreeSha256: await fileTreeHash(stagedFiles) };
  const engineFiles = [await file('data/common/Language/Font.dat', 'engine-distributed-fixture')];
  const wasmBinary = encode('transport-test-only-not-a-wasm-engine');
  const engine = { variant: 'stock', version: '8.6.5', upstream: { repository: 'MeridianOXC/OpenXcom', commit: 'c'.repeat(40) },
    wasmSha256: await sha256(wasmBinary), factorySha256: 'd'.repeat(64), resourceTreeSha256: await fileTreeHash(engineFiles) };
  return { snapshot, build, pipelineReceipt, stagedFiles, engine, engineFiles,
    saveId: 'campaign-one', runId: 'run-one', mode: 'play', allowDiagnostic: true, wasmBinary };
}
async function profileFixture() {
  const input = await fixture();
  const profileProject = structuredClone(project);
  profileProject.runtime.content.mappings.push({ from: 'user/mods/sf-profile-research', to: 'user/mods/sf-profile-research' });
  profileProject.runtime.strategicProfiles = [
    { id: 'baseline', overlayMod: null },
    { id: 'research-subsurface', overlayMod: 'sf-profile-research' },
    { id: 'orbital', overlayMod: 'sf-profile-orbital' },
  ];
  const descriptor = await file('modstudio.project.json', profileProject);
  input.snapshot.files[0] = descriptor;
  input.snapshot.treeSha256 = await fileTreeHash(input.snapshot.files);
  input.build.source.treeSha256 = input.snapshot.treeSha256;
  input.build.projectSha256 = descriptor.sha256;
  input.stagedFiles.push(
    await file('user/mods/sf-profile-research/metadata.yml', 'id: sf-profile-research'),
    await file('user/mods/sf-profile-research/Ruleset/30-strategy.rul', 'events: []'),
  );
  input.build.contentTreeSha256 = await fileTreeHash(input.stagedFiles);
  return input;
}
const hasCode = code => error => error.code === code;

test('a staged artifact is bound to the exact source and generated content is retained', async () => {
  const input = await fixture(), prepared = await prepareRuntime(input);
  assert.equal(new TextDecoder().decode(prepared.files.find(f => f.path.endsWith('display.rul')).bytes), 'planet: generated');
  assert.equal(prepared.receipt.diagnostic, true);
  assert.equal(prepared.receipt.sourceGate, 'BLOCKED');
  assert.equal(prepared.receipt.nativeGameplay, 'NOT_QUALIFIED_BY_LAUNCHER');
  input.stagedFiles[0].bytes.fill(0);
  assert.equal(new TextDecoder().decode(prepared.files.find(f => f.path.endsWith('palette.dat')).bytes), 'authored');
});

test('strategic profile selection binds exactly one overlay and an isolated campaign namespace', async () => {
  const baseline = await prepareRuntime(await profileFixture());
  assert.equal(baseline.receipt.profileId, 'baseline');
  assert.equal(baseline.receipt.profileOverlaySha256, null);
  assert.equal(baseline.receipt.saveNamespace, 'fixture');
  assert.doesNotMatch(new TextDecoder().decode(baseline.options), /sf-profile-(?:research|orbital)/);

  const researchInput = await profileFixture();
  const research = await prepareRuntime({ ...researchInput, profileId: 'research-subsurface' });
  const options = new TextDecoder().decode(research.options);
  assert.match(options, /- id: fixture\n    active: true/);
  assert.match(options, /- id: sf-profile-research\n    active: true/);
  assert.doesNotMatch(options, /sf-profile-orbital/);
  assert.equal(research.receipt.profileId, 'research-subsurface');
  assert.equal(research.receipt.saveNamespace, 'fixture.research-subsurface');
  const overlay = research.files.filter(entry => entry.path.startsWith('user/mods/sf-profile-research/'));
  assert.equal(research.receipt.profileOverlaySha256, await fileTreeHash(overlay));
});

test('strategic profiles reject an unknown selection and an incomplete selected overlay', async () => {
  const unknown = await profileFixture();
  await assert.rejects(prepareRuntime({ ...unknown, profileId: 'unlisted' }), hasCode('PROFILE'));

  const missing = await profileFixture();
  missing.stagedFiles = missing.stagedFiles.filter(entry => entry.path !== 'user/mods/sf-profile-research/metadata.yml');
  missing.build.contentTreeSha256 = await fileTreeHash(missing.stagedFiles);
  await assert.rejects(prepareRuntime({ ...missing, profileId: 'research-subsurface' }), hasCode('PROFILE'));
});

test('stored settings must activate the selected profile overlay only', async () => {
  const input = await profileFixture();
  const researchOptions = 'mods:\n  - id: fixture\n    active: true\n  - id: sf-profile-research\n    active: true\noptions:\n  soundVolume: 17\n';
  input.preferencesFile = await file('options.cfg', researchOptions);
  const prepared = await prepareRuntime({ ...input, profileId: 'research-subsurface' });
  assert.deepEqual(prepared.options, input.preferencesFile.bytes);
  assert.equal(prepared.receipt.profileId, 'research-subsurface');

  const nativeOrder = await profileFixture();
  nativeOrder.preferencesFile = await file('options.cfg',
    'mods:\n  - active: true\n    id: fixture\n  - active: false\n    id: sf-profile-orbital\n' +
    '  - active: true\n    id: sf-profile-research\noptions:\n  soundVolume: 17\n');
  const nativeOrderPrepared = await prepareRuntime({ ...nativeOrder, profileId: 'research-subsurface' });
  assert.deepEqual(nativeOrderPrepared.options, nativeOrder.preferencesFile.bytes);
  assert.equal(nativeOrderPrepared.receipt.profileId, 'research-subsurface');

  const mismatched = await profileFixture();
  mismatched.preferencesFile = await file('options.cfg',
    'mods:\n  - id: fixture\n    active: true\n  - id: sf-profile-orbital\n    active: true\noptions:\n  soundVolume: 17\n');
  await assert.rejects(prepareRuntime({ ...mismatched, profileId: 'research-subsurface' }), hasCode('PROFILE'));

  const extraActive = await profileFixture();
  extraActive.preferencesFile = await file('options.cfg',
    'mods:\n  - id: fixture\n    active: true\n  - id: sf-profile-research\n    active: true\n  - id: unrelated\n    active: true\noptions:\n');
  await assert.rejects(prepareRuntime({ ...extraActive, profileId: 'research-subsurface' }), hasCode('PROFILE'));
});

test('resume requires a native save header whose master and overlay match the selected profile', async () => {
  const input = await profileFixture();
  const baselineSave = await file('baseline.asav', 'mods:\n  - fixture ver: 0.1.0\n---\nformat: 1\n');
  const researchSave = await file('research.asav',
    'mods:\n  - fixture ver: 0.1.0\n  - sf-profile-research ver: 0.1.0\n---\nformat: 1\n');
  const resumeSelection = save => ({ path: save.path, sha256: save.sha256 });
  const resumed = await prepareRuntime({ ...input, profileId: 'research-subsurface', saveFiles: [researchSave],
    resumeSelection: resumeSelection(researchSave) });
  assert.equal(resumed.receipt.profileId, 'research-subsurface');
  assert.equal(resumed.args.at(-1), '-continue');
  await assert.rejects(prepareRuntime({ ...input, profileId: 'research-subsurface', saveFiles: [baselineSave],
    resumeSelection: resumeSelection(baselineSave) }), hasCode('SAVE'));
  const malformed = await file('malformed.asav', 'name: no-mod-list\n---\nformat: 1\n');
  await assert.rejects(prepareRuntime({ ...input, profileId: 'research-subsurface', saveFiles: [malformed],
    resumeSelection: resumeSelection(malformed) }), hasCode('SAVE'));
});

test('unbuilt edits cannot launch an old generated artifact', async () => {
  const input = await fixture();
  input.snapshot.files[1] = await file(input.snapshot.files[1].path, 'placeholder: changed');
  input.snapshot.treeSha256 = await fileTreeHash(input.snapshot.files); input.snapshot.generation++;
  await assert.rejects(prepareRuntime(input), hasCode('STALE_BUILD'));
});

test('early preflight distinguishes stale generation from a changed tree without granting byte acceptance', async () => {
  const input = await fixture();
  assert.doesNotThrow(() => requireCurrentBuild(input.snapshot, input.build));
  input.snapshot.generation = 2;
  assert.throws(() => requireCurrentBuild(input.snapshot, input.build), e =>
    e.code === 'STALE_BUILD' && /Source bytes match/.test(e.message) && /Build generation: 0; saved generation: 2/.test(e.message));
  await assert.rejects(prepareRuntime(input), hasCode('STALE_BUILD'));
  input.snapshot.treeSha256 = 'f'.repeat(64);
  assert.throws(() => requireCurrentBuild(input.snapshot, input.build), e =>
    e.code === 'STALE_BUILD' && /revision or content differs/.test(e.message));
  input.build.projectId = 'wrong-project';
  assert.throws(() => requireCurrentBuild(input.snapshot, input.build), hasCode('BUILD'));
  const forged = await fixture();
  forged.snapshot.files[1].bytes[0] ^= 1;
  assert.doesNotThrow(() => requireCurrentBuild(forged.snapshot, forged.build));
  await assert.rejects(prepareRuntime(forged), hasCode('HASH'));
});

test('a fresh build of an edited generation can launch without resetting its identity', async () => {
  const input = await fixture();
  input.snapshot.files[1] = await file(input.snapshot.files[1].path, 'placeholder: edited-and-rebuilt');
  input.snapshot.treeSha256 = await fileTreeHash(input.snapshot.files); input.snapshot.generation = 7;
  input.build.source.treeSha256 = input.snapshot.treeSha256; input.build.source.generation = 7;
  const prepared = await prepareRuntime(input);
  assert.equal(prepared.receipt.source.generation, 7);
});

test('an incomplete source gate remains a diagnostic boundary', async () => {
  const input = await fixture(); input.allowDiagnostic = false;
  await assert.rejects(prepareRuntime(input), hasCode('INCOMPLETE_GAME'));
  input.allowDiagnostic = true; input.build.pipeline.exitCode = 1;
  await assert.rejects(prepareRuntime(input), hasCode('BUILD'));
});

test('tampered source, staged data, receipt and engine resources fail independently', async () => {
  for (const key of ['snapshot', 'stagedFiles', 'pipelineReceipt', 'engineFiles']) {
    const input = await fixture();
    if (key === 'snapshot') input.snapshot.files[1].bytes[0] ^= 1;
    else if (key === 'pipelineReceipt') input.pipelineReceipt[0] ^= 1;
    else input[key][0].bytes[0] ^= 1;
    await assert.rejects(prepareRuntime(input), hasCode('HASH'));
  }
});

test('project data cannot overwrite engine resources or state', async () => {
  const input = await fixture();
  input.stagedFiles.push(await file('user/fixture/_quick_.asav', 'not-source'));
  input.build.contentTreeSha256 = await fileTreeHash(input.stagedFiles);
  await assert.rejects(prepareRuntime(input), hasCode('BUILD'));
  const other = await fixture(); other.engineFiles.push(await file('data/XCOM/retail.dat', 'outside-engine-resources'));
  other.engine.resourceTreeSha256 = await fileTreeHash(other.engineFiles);
  await assert.rejects(prepareRuntime(other), hasCode('ENGINE'));
});

test('portable file paths and collision rules protect every mount', async () => {
  for (const name of ['', '/tmp/a', '../a', 'a/../b', 'a/./b', 'a//b', 'a/', 'a\\b', 'a:b', '.git/config',
    'CON', 'NUL.txt', 'x. ', 'a\u0000b', 'a\nb']) assert.throws(() => relativePath(name));
  assert.equal(relativePath('a'), 'a'); assert.equal(relativePath('Ruleset/11-display.rul'), 'Ruleset/11-display.rul');
  await assert.rejects(verifyFiles([await file('A/b', '1'), await file('a/B', '2')]), hasCode('COLLISION'));
  await assert.rejects(verifyFiles([await file('a', '1'), await file('a/b', '2')]), hasCode('COLLISION'));
});

test('save selection is explicit and cannot write mod or config paths', async () => {
  const input = await fixture();
  input.saveFiles = [await file('_quick_.asav', 'actual-native-format-is-engine-owned')];
  assert.equal((await prepareRuntime(input)).saves.length, 1);
  input.saveFiles = [await file('mods/fixture/metadata.yml', 'overwrite')];
  await assert.rejects(prepareRuntime(input), hasCode('SAVE'));
  delete input.saveId; await assert.rejects(prepareRuntime(input), hasCode('IDENTITY'));
});

test('native preferences retain exact bytes independently of game source and saves', async () => {
  const input = await fixture();
  input.preferencesFile = await file('options.cfg', 'mods:\n  - id: fixture\n    active: true\noptions:\n  soundVolume: 17\n  musicVolume: 0\n');
  const prepared = await prepareRuntime(input);
  assert.deepEqual(prepared.options, input.preferencesFile.bytes);
  assert.equal(prepared.receipt.preferences.origin, 'stored-native-options');
  assert.deepEqual(prepared.args.slice(-2), ['-master', 'fixture']);
  assert.equal(prepared.saves.length, 0);
  input.preferencesFile.bytes[0] ^= 1;
  assert.notDeepEqual(prepared.options, input.preferencesFile.bytes);
  await assert.rejects(prepareRuntime(input), hasCode('HASH'));
});

test('stock cannot claim ModLab mode and an old engine is refused', async () => {
  const input = await fixture(); input.mode = 'debug';
  await assert.rejects(prepareRuntime(input), hasCode('MODE'));
  input.engine.variant = 'modlab';
  const prepared = await prepareRuntime(input);
  assert.equal(prepared.environment.OXCE_CORRELATION_ID, input.runId);
  input.engine.version = '8.5.99'; await assert.rejects(prepareRuntime(input), hasCode('ENGINE'));
});

function traceRows(correlation = 'run-one', phase = 'Game::loadMods') {
  return [{ schema: 1, sequence: 1, correlation_id: correlation, kind: 'phase-begin', phase },
    { schema: 1, sequence: 2, correlation_id: correlation, kind: 'phase-end', phase, outcome: 'success' }];
}
function traceBytes(rows) { return encode(rows.map(row => JSON.stringify(row)).join('\n') + '\n'); }
test('a readable complete matching trace is distinct from loader exit status', () => {
  assert.equal(inspectCompileTrace(traceBytes(traceRows()), 'run-one').completeLoaderTrace, true);
  assert.throws(() => inspectCompileTrace(traceBytes(traceRows('other-run')), 'run-one'));
  assert.throws(() => inspectCompileTrace(traceBytes(traceRows().slice(0, 1)), 'run-one'));
  const rows = traceRows(); rows[1].sequence = 3;
  assert.throws(() => inspectCompileTrace(traceBytes(rows), 'run-one'));
  assert.throws(() => inspectCompileTrace(encode(''), 'run-one'));
  assert.throws(() => inspectCompileTrace(traceBytes(traceRows()), 'run-one', 'validate'));
  assert.equal(inspectCompileTrace(traceBytes(traceRows('run-one', 'validate-rulesets')), 'run-one', 'validate').requiredPhase, 'validate-rulesets');
});

function memoryFilesystemDouble() {
  const files = new Map(), directories = new Set(['/']);
  return {
    files, mkdirTree(path) { directories.add(path); },
    writeFile(path, bytes) { files.set(path, bytes.slice()); },
    readFile(path) { if (!files.has(path)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files.get(path).slice(); },
    readdir(path) { return ['.', '..', ...Array.from(files.keys()).filter(p => p.startsWith(path + '/') && !p.slice(path.length + 1).includes('/')).map(p => p.slice(path.length + 1))]; },
    stat() { return { mode: 0o100644 }; }, isFile() { return true; },
  };
}
let doubleNumber = 0;
async function verifiedDouble(input, factory) {
  const name = `__oxceRuntimeContractDouble${++doubleNumber}`;
  globalThis[name] = factory;
  const bytes = encode(`export default globalThis[${JSON.stringify(name)}];`);
  input.engine.factorySha256 = await sha256(bytes);
  try { return await loadEngineFactory({ bytes, expectedSha256: input.engine.factorySha256 }); }
  finally { delete globalThis[name]; }
}
test('factory bytes are measured before import and an unverified function is refused', async () => {
  const input = await fixture(), prepared = await prepareRuntime(input);
  await assert.rejects(loadEngineFactory({ bytes: encode('throw new Error("must not execute")'), expectedSha256: '0'.repeat(64) }), hasCode('HASH'));
  await assert.rejects(createRuntimeSession({ factory: async () => ({}), prepared, wasmBinary: input.wasmBinary }), hasCode('HASH'));
});
test('Asyncify initial return is not completion; preRun precedes main and only onExit settles', async () => {
  const input = await fixture(); input.engine.variant = 'modlab'; input.mode = 'validate';
  const FS = memoryFilesystemDouble();
  let hooks, called = 0;
  const factoryDouble = async options => {
    hooks = options;
    assert.equal(options.locateFile('openxcom.wasm'), 'openxcom.wasm');
    const module = { FS, ENV: { OXCE_VALIDATE_RULESETS: 'old' }, callMain(args) {
      called++; assert.deepEqual(args, prepared.args);
      assert.equal(module.ENV.OXCE_CORRELATION_ID, 'run-one');
      assert.ok(FS.files.has('/runtime/user/mods/fixture/metadata.yml'));
    } };
    for (const hook of options.preRun) hook(module);
    return module;
  };
  const factory = await verifiedDouble(input, factoryDouble), prepared = await prepareRuntime(input);
  const session = await createRuntimeSession({ factory, prepared, wasmBinary: input.wasmBinary });
  assert.equal(session.state, 'ready'); session.start();
  assert.equal(session.state, 'running'); assert.equal(called, 1);
  assert.throws(() => session.start());
  let done = false; session.finished.then(() => { done = true; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(done, false);
  FS.writeFile('/runtime/user/fixture/_quick_.asav', encode('native-save-fixture'));
  FS.writeFile('/runtime/diagnostics/compile.jsonl', traceBytes(traceRows('run-one', 'validate-rulesets')));
  hooks.onExit(0);
  const result = await session.finished;
  assert.equal(session.state, 'exited'); assert.equal(result.exitCode, 0);
  assert.equal(result.saves[0].path, '_quick_.asav'); assert.equal(result.traceInspection.completeLoaderTrace, true);
});

test('a zero exit with missing observer output is not successful debugging evidence', async () => {
  const input = await fixture(); input.engine.variant = 'modlab'; input.mode = 'validate';
  const FS = memoryFilesystemDouble();
  let hooks;
  const factory = await verifiedDouble(input, async options => { hooks = options; const module = { FS, ENV: {}, callMain() {} };
    options.preRun.forEach(hook => hook(module)); return module; });
  const prepared = await prepareRuntime(input);
  const session = await createRuntimeSession({ prepared, wasmBinary: input.wasmBinary, factory });
  session.start(); hooks.onExit(0);
  const result = await session.finished;
  assert.equal(session.state, 'failed'); assert.match(result.traceError, /readable trace/);
});

test('engine producer manifest order and runtime canonical order are separately verified', async () => {
  const producerFiles = [
    await file('data/common/Language/A/strings.yml', 'first'),
    await file('data/common/Language/A-other.yml', 'second'),
    await file('licenses/OXCE.txt', 'license')
  ];
  const declared = producerFiles.map(({ path, sha256 }) => ({ path, sha256 }));
  const ordered = declared.filter(f => f.path.startsWith('data/')).map(f => [f.path, f.sha256]);
  const manifest = { schema: 1, files: declared, resourceTreeSha256: await sha256(encode(ordered)) };
  const measured = await verifyFiles(producerFiles);
  const identity = await engineResourceTreeIdentity(manifest, measured);
  assert.equal(identity.producerResourceTreeSha256, manifest.resourceTreeSha256);
  assert.equal(identity.resourceTreeSha256, await fileTreeHash(measured.filter(f => f.path.startsWith('data/'))));
  assert.notEqual(identity.producerResourceTreeSha256, identity.resourceTreeSha256);
  assert.equal(identity.producerResourceTreeOrder, 'manifest-v1');
  assert.equal(identity.resourceTreeOrder, 'path-utf16-v1');
  await assert.rejects(engineResourceTreeIdentity({ ...manifest, files: [...declared].reverse() }, measured), hasCode('HASH'));
  await assert.rejects(engineResourceTreeIdentity({ ...manifest, resourceTreeSha256: '0'.repeat(64) }, measured), hasCode('HASH'));
  await assert.rejects(engineResourceTreeIdentity({ ...manifest, files: declared.slice(1) }, measured), hasCode('HASH'));
  await assert.rejects(engineResourceTreeIdentity({ ...manifest, schema: 2 }, measured), hasCode('ENGINE'));
});


import {projectBinding,launchUrl,readLaunchIntent,requireLaunchBinding,workshopBase,answerLaunchProbe,acceptsLaunchAck} from '../studio-launch-contract.mjs';
const studioLaunchSource={projectId:'signal-frontier',repository:'https://github.com/example/game',commit:'a'.repeat(40),treeSha256:'b'.repeat(64),generation:3};
test('Studio launch fragment carries mode and opaque binding, not repository URL',async()=>{
  const binding=await projectBinding(studioLaunchSource);
  const url=new URL(launchUrl('https://example.test/workshop/',{mode:'debug',binding}));
  assert.equal(url.search,'');assert.ok(!url.href.includes('github.com'));
  assert.deepEqual(readLaunchIntent(url.hash),{mode:'debug',binding});
  await requireLaunchBinding(readLaunchIntent(url.hash),studioLaunchSource,'debug');
});
test('Studio launch refuses changed source, commit, project, repository and mode',async()=>{
  const intent={mode:'play',binding:await projectBinding(studioLaunchSource)};
  for(const candidate of [{...studioLaunchSource,treeSha256:'c'.repeat(64)},{...studioLaunchSource,commit:'c'.repeat(40)},{...studioLaunchSource,projectId:'other'},{...studioLaunchSource,repository:'https://github.com/example/other'}])
    await assert.rejects(requireLaunchBinding(intent,candidate),/does not match/);
  await assert.rejects(requireLaunchBinding(intent,studioLaunchSource,'debug'),/does not match/);
  await requireLaunchBinding(intent,{...studioLaunchSource,generation:9},'play');
});
test('Studio malformed intents and unsafe workshop endpoints are refused',()=>{
  for(const url of ['http://example.test/','https://user:pass@example.test/','https://example.test/?x=1','https://example.test/#x','https://example.test/workshop'])assert.throws(()=>workshopBase(url));
  for(const hash of ['#oxceStudio=2&mode=play&binding='+ 'a'.repeat(64),'#oxceStudio=1&mode=hack&binding='+ 'a'.repeat(64),'#oxceStudio=1&mode=play&mode=debug&binding='+ 'a'.repeat(64),'#oxceStudio=1&mode=play&binding=bad'])assert.throws(()=>readLaunchIntent(hash));
  assert.equal(readLaunchIntent(''),null);
});
test('Studio capability-port handshake rejects unready, stale and replayed replies',async()=>{
  const intent={mode:'play',binding:await projectBinding(studioLaunchSource)};
  const probe={type:'oxce.studio.probe/v1',...intent,challenge:crypto.randomUUID()};
  assert.equal(acceptsLaunchAck(answerLaunchProbe(probe,intent,true),probe),true);
  assert.equal(acceptsLaunchAck(answerLaunchProbe(probe,intent,false),probe),false);
  assert.equal(acceptsLaunchAck(answerLaunchProbe(probe,null,true),probe),false);
  assert.equal(acceptsLaunchAck(answerLaunchProbe(probe,{...intent,mode:'debug'},true),probe),false);
  assert.equal(acceptsLaunchAck({...answerLaunchProbe(probe,intent,true),challenge:crypto.randomUUID()},probe),false);
});

test('offline readiness requires a controlling activated worker; late progress cannot regress ready', () => {
  const progress = { complete: 994, total: 994 };
  assert.equal(offlineStatus({ progress }), 'Preparing offline access · 994/994');
  assert.equal(offlineStatus({ controlled: true, active: false, progress }), 'Preparing offline access · 994/994');
  assert.equal(offlineStatus({ controlled: true, active: true, progress }), 'Offline ready');
  assert.equal(offlineStatus({ controlled: true, active: true, progress, failure: true }), 'Offline ready');
  assert.equal(offlineStatus({ controlled: true, active: true, waiting: true, progress }), 'Update ready · reopen after playing');
  assert.equal(offlineStatus({ failure: true, progress }), 'Online · offline setup incomplete');
  assert.equal(offlineStatus({ progress: { complete: 2, total: 1 } }), 'Preparing offline access');
});



test('selected recovery accepts exactly one matching verified native save, using native Continue', async () => {
  const input = await fixture(), save = await file('checkpoint.sav', 'synthetic save bytes');
  const resumeSelection = { path: save.path, sha256: save.sha256 };
  const prepared = await prepareRuntime({ ...input, saveFiles: [save], resumeSelection });
  assert.equal(prepared.args.at(-1), '-continue');
  assert.deepEqual(prepared.receipt.resumeSelection, resumeSelection);
  assert.equal(prepared.args.includes('-load'), false);
  for (const saveFiles of [[], [await file('other.sav', 'synthetic save bytes')], [await file('checkpoint.sav', 'changed')],
    [save, await file('other.sav', 'other')]]) {
    await assert.rejects(prepareRuntime({ ...input, saveFiles, resumeSelection }), hasCode('SAVE'));
  }
  assert.equal((await prepareRuntime({ ...input, saveFiles: [save] })).args.includes('-continue'), false);
});

test('resume copy preserves source, verifies bytes, refuses stale choice and nonempty destination', async () => {
  const save = await file('checkpoint.sav', 'synthetic save bytes');
  const rows = new Map([['origin/checkpoint.sav', { bytes: save.bytes, sha256: save.sha256 }]]);
  const workspace = {
    async listSaves(ns) { return [...rows.keys()].filter(k => k.startsWith(ns + '/')); },
    async readSave(ns, name) { return rows.get(ns + '/' + name); },
    async writeSave(ns, name, bytes, opt) {
      assert.equal(opt.expectedSha256, null);
      const key = ns + '/' + name;
      assert.equal(rows.has(key), false);
      rows.set(key, { bytes: bytes.slice(), sha256: await sha256(bytes) });
    },
  };
  const request = { sourceNamespace: 'origin', targetNamespace: 'copy', name: save.path, expectedSha256: save.sha256 };
  assert.deepEqual(await copySaveForResume(workspace, request), { path: save.path, sha256: save.sha256 });
  assert.deepEqual(rows.get('origin/checkpoint.sav').bytes, save.bytes);
  assert.deepEqual(rows.get('copy/checkpoint.sav').bytes, save.bytes);
  assert.notEqual(rows.get('copy/checkpoint.sav').bytes, rows.get('origin/checkpoint.sav').bytes);
  await assert.rejects(copySaveForResume(workspace, request), hasCode('SAVE'));
  await assert.rejects(copySaveForResume(workspace, { ...request, targetNamespace: 'copy2', expectedSha256: 'f'.repeat(64) }), hasCode('SAVE'));
  await assert.rejects(copySaveForResume(workspace, { ...request, targetNamespace: 'origin' }), hasCode('SAVE'));
  rows.get('origin/checkpoint.sav').bytes = encode('corrupted');
  await assert.rejects(copySaveForResume(workspace, { ...request, targetNamespace: 'copy3' }), hasCode('SAVE'));
  assert.equal(rows.has('copy3/checkpoint.sav'), false);
});

test('campaign discovery is scoped by project and native-save namespace', async () => {
  const keys = [
    ['fixture', 'fixture.campaign-1', 'first.sav'],
    ['fixture', 'fixture.campaign-1', 'second.asav'],
    ['fixture', 'fixture.campaign-2', 'other.sav'],
    ['fixture', 'fixture.bad', 'options.cfg'],
    ['fixture', 'fixture2.campaign-3', 'other.sav'],
    ['fixture', 'settings.stock.campaign-1', 'options.cfg'],
    ['different-project', 'fixture.campaign-4', 'other.sav']
  ];
  const store = { listSaves: async prefix => { assert.deepEqual(prefix, ['fixture']); return keys.map(key => ({ key })); } };
  assert.deepEqual(await listNativeSaveNamespaces(store, 'fixture', 'fixture'), ['fixture.campaign-1', 'fixture.campaign-2']);
});
