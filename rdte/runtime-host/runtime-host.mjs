/* SPDX-License-Identifier: GPL-3.0-or-later
 * Transport for the real OXCE/ModLab WASM runtime. This module does not interpret rules.
 */
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const ID = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const MAX_FILES = 16384;
const MAX_BYTES = 512 * 1024 * 1024;
const verifiedFactories = new WeakMap();

export class RuntimeInputError extends Error {
  constructor(code, message) { super(message); this.name = 'RuntimeInputError'; this.code = code; }
}
function requireValue(condition, code, message) {
  if (!condition) throw new RuntimeInputError(code, message);
}
export function relativePath(value) {
  requireValue(typeof value === 'string' && value.length > 0 && value.length <= 1024,
    'PATH', 'Expected a relative file path');
  const parts = value.split('/');
  requireValue(parts.every(part => part && part !== '.' && part !== '..' &&
    part.toLowerCase() !== '.git' && !/[\\<>:"|?*\u0000-\u001f]/u.test(part) &&
    !/[. ]$/.test(part) && !/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part) &&
    part === part.normalize('NFC')), 'PATH', `Unsafe or nonportable path: ${value}`);
  return value;
}
function identifier(value) {
  requireValue(typeof value === 'string' && ID.test(value), 'IDENTITY', 'Invalid project or session identifier');
  return value;
}
function repository(value) {
  let url;
  try { url = new URL(value); } catch { throw new RuntimeInputError('IDENTITY', 'Invalid repository identity'); }
  requireValue(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash,
    'IDENTITY', 'Repository identity must be an HTTPS URL without credentials');
  return url.href.replace(/\/$/, '');
}
function yamlScalar(value, code, label) {
  const raw = value.trim();
  let parsed = raw;
  if (raw.startsWith("'") && raw.endsWith("'")) parsed = raw.slice(1, -1).replace(/''/g, "'");
  else if (raw.startsWith('"') && raw.endsWith('"')) {
    try { parsed = JSON.parse(raw); } catch { throw new RuntimeInputError(code, `${label} is malformed`); }
  } else requireValue(!/[#\[\]{}&,*!|>'"%@`]/u.test(raw), code, `${label} uses unsupported YAML syntax`);
  requireValue(typeof parsed === 'string' && parsed.length > 0 && !/[\r\n\u0000-\u001f]/u.test(parsed),
    code, `${label} is malformed`);
  return parsed;
}
function yamlSectionLines(text, key, code, label) {
  const rows = text.split(/\r?\n/), starts = [];
  for (let i = 0; i < rows.length; i++) if (rows[i] === `${key}:`) starts.push(i);
  requireValue(starts.length === 1, code, `${label} must contain exactly one ${key} list`);
  const values = [];
  for (let i = starts[0] + 1; i < rows.length; i++) {
    const line = rows[i];
    if (line === '---' || (/^[^\s#]/u.test(line))) break;
    if (!line.trim() || /^\s+#/u.test(line)) continue;
    values.push(line);
  }
  return values;
}
function activeModIdsFromOptions(bytes) {
  const text = decoder.decode(bytes);
  const rows = yamlSectionLines(text, 'mods', 'PROFILE', 'Stored settings');
  const mods = new Map(); let current = null;
  const finish = () => {
    if (!current) return;
    requireValue(current.id && typeof current.active === 'boolean', 'PROFILE',
      'Stored settings contain an incomplete mod selection');
    requireValue(!mods.has(current.id), 'PROFILE', 'Stored settings repeat a mod selection');
    mods.set(current.id, current.active); current = null;
  };
  const assign = (name, value) => {
    if (name === 'id') {
      requireValue(current.id === undefined, 'PROFILE', 'Stored settings repeat a mod id');
      current.id = yamlScalar(value, 'PROFILE', 'Stored mod id');
    } else if (name === 'active') {
      requireValue(current.active === undefined, 'PROFILE', 'Stored settings repeat a mod activation field');
      requireValue(value === 'true' || value === 'false', 'PROFILE', 'Stored mod activation is invalid');
      current.active = value === 'true';
    }
  };
  for (const line of rows) {
    const item = /^  - ([a-zA-Z][a-zA-Z0-9_-]*):\s*(.*?)\s*$/u.exec(line);
    if (item) { finish(); current = {}; assign(item[1], item[2]); continue; }
    const field = /^    ([a-zA-Z][a-zA-Z0-9_-]*):\s*(.*?)\s*$/u.exec(line);
    requireValue(!!field && current, 'PROFILE', 'Stored settings contain an unsupported mod list');
    assign(field[1], field[2]);
  }
  finish();
  return [...mods].filter(([, active]) => active).map(([id]) => id).sort();
}
function modIdsFromSave(bytes) {
  const text = decoder.decode(bytes);
  const firstDocument = text.split(/^---\s*$/mu, 1)[0];
  const rows = yamlSectionLines(firstDocument, 'mods', 'SAVE', 'Selected save');
  const ids = [];
  for (const line of rows) {
    const item = /^  -\s+(.+?)\s*$/u.exec(line);
    requireValue(!!item, 'SAVE', 'Selected save contains an unsupported mod list');
    const name = yamlScalar(item[1], 'SAVE', 'Saved mod id');
    const id = name.split(' ver: ', 1)[0];
    requireValue(ID.test(id), 'SAVE', 'Selected save contains an invalid mod id');
    ids.push(id);
  }
  requireValue(new Set(ids).size === ids.length, 'SAVE', 'Selected save repeats a mod id');
  return ids.sort();
}
function requireProfileModSet(actual, expected, code, label) {
  const normalized = [...expected].sort();
  requireValue(actual.length === normalized.length && actual.every((id, i) => id === normalized[i]),
    code, `${label} does not match the selected campaign posture`);
}
export async function sha256(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x => x.toString(16).padStart(2, '0')).join('');
}

/** Hash the actual standalone ES-module bytes before importing executable code. */
export async function loadEngineFactory({ bytes, expectedSha256 }) {
  const source = bytesOf(bytes), measured = await sha256(source);
  requireValue(HASH.test(expectedSha256) && measured === expectedSha256, 'HASH', 'Engine factory digest mismatch');
  const node = typeof process !== 'undefined' && process.versions?.node;
  const url = node ? `data:text/javascript;base64,${Buffer.from(source).toString('base64')}` :
    URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  try {
    const module = await import(url);
    const factory = module.default;
    requireValue(typeof factory === 'function', 'ENGINE', 'The standalone engine module must export a default factory');
    verifiedFactories.set(factory, measured);
    return factory;
  } finally { if (!node) URL.revokeObjectURL(url); }
}
function bytesOf(value) {
  requireValue(value instanceof Uint8Array && value.byteLength <= MAX_BYTES,
    'BYTES', 'Expected bounded Uint8Array file contents');
  return value.slice();
}
function pathsDoNotCollide(files) {
  const seen = new Set();
  for (const { path } of files) {
    const key = relativePath(path).toLowerCase();
    requireValue(!seen.has(key), 'COLLISION', `Duplicate or case-colliding file: ${path}`);
    seen.add(key);
  }
  for (const key of seen) {
    const parts = key.split('/');
    for (let i = 1; i < parts.length; i++) {
      requireValue(!seen.has(parts.slice(0, i).join('/')), 'COLLISION', `File/directory collision: ${key}`);
    }
  }
}
export async function verifyFiles(input, { allowEmpty = false } = {}) {
  requireValue(Array.isArray(input) && (allowEmpty || input.length > 0) && input.length <= MAX_FILES,
    'FILES', 'Invalid file count');
  pathsDoNotCollide(input);
  let size = 0;
  const files = [];
  for (const entry of input) {
    const bytes = bytesOf(entry.bytes);
    size += bytes.byteLength;
    requireValue(size <= MAX_BYTES, 'BYTES', 'File set exceeds its byte budget');
    const hash = await sha256(bytes);
    requireValue(HASH.test(entry.sha256) && hash === entry.sha256, 'HASH', `File digest mismatch: ${entry.path}`);
    if (entry.size !== undefined) requireValue(entry.size === bytes.length, 'BYTES', `File size mismatch: ${entry.path}`);
    files.push({ path: entry.path, sha256: hash, bytes });
  }
  return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
export async function fileTreeHash(files) {
  const pairs = files.map(file => [file.path, file.sha256]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return sha256(encoder.encode(JSON.stringify(pairs)));
}
/** Verify the measured schema-1 producer's ordered resource digest, then derive
 * the runtime's canonical sorted-path identity from the same verified bytes.
 * Never reinterpret an unverified producer digest as the canonical digest.
 */
export async function engineResourceTreeIdentity(manifest, verifiedFiles) {
  requireValue(manifest?.schema === 1 && Array.isArray(manifest.files),
    'ENGINE', 'Unsupported engine package manifest schema');
  const measured = verifiedFiles.filter(file => file.path.startsWith('data/'));
  const byPath = new Map(measured.map(file => [file.path, file.sha256]));
  const declared = manifest.files.filter(file => file.path.startsWith('data/'));
  const seen = new Set();
  requireValue(measured.length === declared.length && measured.length > 0 && byPath.size === measured.length,
    'HASH', 'Engine resource declaration does not cover measured files');
  const ordered = declared.map(file => {
    requireValue(!seen.has(file.path) && byPath.get(file.path) === file.sha256,
      'HASH', 'Engine resource declaration differs from measured bytes');
    seen.add(file.path);
    return [file.path, file.sha256];
  });
  const producer = await sha256(encoder.encode(JSON.stringify(ordered)));
  requireValue(HASH.test(manifest.resourceTreeSha256) && producer === manifest.resourceTreeSha256,
    'HASH', 'Engine producer resource identity mismatch');
  return {
    producerResourceTreeSha256: producer,
    producerResourceTreeOrder: 'manifest-v1',
    resourceTreeSha256: await fileTreeHash(measured),
    resourceTreeOrder: 'path-utf16-v1'
  };
}

function under(path, root) { return path.startsWith(`${root}/`); }
function checkRoots(roots) {
  requireValue(Array.isArray(roots) && roots.length > 0, 'PROJECT', 'Project roots are required');
  roots.forEach(relativePath);
  for (let i = 0; i < roots.length; i++) for (let j = i + 1; j < roots.length; j++) {
    const a = roots[i].toLowerCase(), b = roots[j].toLowerCase();
    requireValue(a !== b && !under(a, b) && !under(b, a), 'COLLISION', 'Project roots overlap');
  }
}
export function readProject(bytes) {
  const project = JSON.parse(decoder.decode(bytes));
  requireValue(project.format === 'oxce-mod-studio/project/v0.1' && project.runtime?.engineFamily === 'oxce',
    'PROJECT', 'Unsupported Mod Studio project format');
  identifier(project.id); identifier(project.runtime.activeMaster); identifier(project.state?.saveNamespace);
  requireValue(project.repository?.origin === 'workspace' && project.repository.projectRoot === '.',
    'PROJECT', 'A snapshot must start at the project descriptor directory');
  requireValue(project.runtime.content?.kind === 'staged-artifact' && project.build?.artifacts?.[project.runtime.content.artifact],
    'PROJECT', 'The project must declare a staged runtime artifact');
  requireValue(project.resources?.retailGameDataRequired === false &&
    Array.isArray(project.resources.allowedOrigins) && project.resources.allowedOrigins.length > 0 &&
    project.resources.allowedOrigins.every(x => ['engine-distribution', 'project-authored'].includes(x)),
    'PROJECT', 'This launcher accepts engine-distributed and project-authored resources');
  requireValue(project.state.storage === 'outside-source' && project.state.saveSelection === 'explicit-save-id',
    'PROJECT', 'Runtime saves must remain outside source');
  const mappings = project.runtime.content.mappings;
  requireValue(Array.isArray(mappings) && mappings.length > 0, 'PROJECT', 'Runtime mappings are required');
  checkRoots(mappings.map(x => x.from)); checkRoots(mappings.map(x => x.to));
  const engineRoots = project.runtime.engineResourceRoots;
  checkRoots(engineRoots);
  requireValue(engineRoots.every(x => ['data/common', 'data/standard'].includes(x)), 'PROJECT', 'Unrecognized engine resource root');
  for (const mapping of mappings) {
    requireValue(under(mapping.to, 'data') || under(mapping.to, 'user/mods'), 'PROJECT', 'Game data must map to resource or mod roots');
    requireValue(!engineRoots.some(root => mapping.to.toLowerCase() === root || under(mapping.to.toLowerCase(), root) || under(root, mapping.to.toLowerCase())),
      'COLLISION', 'Project content must not replace engine resource roots');
  }
  return project;
}

function strategicProfile(project, profileId = 'baseline') {
  const profiles = project.runtime.strategicProfiles ?? [{ id: 'baseline', overlayMod: null }];
  requireValue(Array.isArray(profiles) && profiles.length > 0, 'PROFILE', 'Strategic profile catalog is empty');
  const ids = new Set();
  for (const profile of profiles) {
    requireValue(profile && typeof profile.id === 'string' && ID.test(profile.id) && !ids.has(profile.id),
      'PROFILE', 'Strategic profile IDs must be unique identifiers');
    ids.add(profile.id);
    requireValue(profile.overlayMod === null || typeof profile.overlayMod === 'string' && ID.test(profile.overlayMod),
      'PROFILE', 'Strategic profile overlay ID is invalid');
  }
  const selected = profiles.find(profile => profile.id === profileId);
  requireValue(!!selected, 'PROFILE', 'Choose a supported strategic profile before starting this campaign');
  return selected;
}

/** Cheap identity preflight. This does not authenticate bytes or admit a
 * runtime: prepareRuntime still verifies source, content, receipt and engine. */
export function requireCurrentBuild(snapshot, build) {
  requireValue(snapshot && COMMIT.test(snapshot.commit) && HASH.test(snapshot.treeSha256) &&
    Number.isSafeInteger(snapshot.generation) && snapshot.generation >= 0,
    'IDENTITY', 'An exact checkout and working-copy generation are required');
  const sourceRepository = repository(snapshot.repository);
  requireValue(build?.format === 'oxce-mod-studio/runtime-content/v0.1' && build.projectId === snapshot.projectId,
    'BUILD', 'A staged-content build receipt is required');
  const sameTree = build.source?.repository === sourceRepository && build.source.commit === snapshot.commit &&
    build.source.treeSha256 === snapshot.treeSha256;
  if (!sameTree || build.source.generation !== snapshot.generation) {
    const built = Number.isSafeInteger(build.source?.generation) && build.source.generation >= 0
      ? String(build.source.generation) : 'unknown';
    const reason = sameTree
      ? 'Source bytes match, but the saved working-copy generation differs.'
      : 'The saved source revision or content differs from this build.';
    throw new RuntimeInputError('STALE_BUILD',
      'Source has changed since this game artifact was built; rebuild before launching. ' +
      reason + ' Build generation: ' + built + '; saved generation: ' + snapshot.generation +
      '. Rebuild the saved project in a trusted executor, then select its matching workshop. Existing saves are retained.');
  }
}

/** Discover native-save campaigns via the existing pinned workspace adapter.
 * The current store API returns values as well as keys; a key-only upstream API
 * is a future optimization, not a local modification of the verified adapter.
 */
export async function listNativeSaveNamespaces(store, projectId, prefix) {
  identifier(projectId); identifier(prefix);
  const rows = await store.listSaves([projectId]);
  return [...new Set(rows.map(({ key }) => key).filter(key => Array.isArray(key) && key.length === 3 &&
    key[0] === projectId && typeof key[1] === 'string' && key[1].startsWith(prefix + '.') &&
    typeof key[2] === 'string' && /\.(?:a?sav)$/.test(key[2])).map(key => key[1]))].sort();
}

/** Copy a selected native slot into a fresh recovery namespace. Never modify the source. */
export async function copySaveForResume(workspace, { sourceNamespace, targetNamespace, name, expectedSha256 }) {
  relativePath(name);
  requireValue(!name.includes('/') && /\.(?:a?sav)$/.test(name) && HASH.test(expectedSha256),
    'SAVE', 'Select a native saved game with a verified digest');
  requireValue(sourceNamespace !== targetNamespace && (await workspace.listSaves(targetNamespace)).length === 0,
    'SAVE', 'The continuation campaign must be empty');
  const source = await workspace.readSave(sourceNamespace, name);
  requireValue(source && source.sha256 === expectedSha256 && await sha256(source.bytes) === expectedSha256,
    'SAVE', 'The selected save changed or was corrupted; refresh the list and select it again');
  await workspace.writeSave(targetNamespace, name, source.bytes, { expectedSha256: null });
  const copied = await workspace.readSave(targetNamespace, name);
  requireValue(copied && copied.sha256 === expectedSha256 && await sha256(copied.bytes) === expectedSha256,
    'SAVE', 'Could not verify the continuation copy');
  return { path: name, sha256: expectedSha256 };
}

/** Prepare and verify an immutable launch input before creating any runtime. */
export async function prepareRuntime({ snapshot, build, pipelineReceipt, stagedFiles, engine, engineFiles,
  saveFiles = [], preferencesFile = null, saveId, runId, mode = 'play', allowDiagnostic = false, resumeSelection = null,
  profileId = 'baseline' }) {
  requireValue(snapshot && COMMIT.test(snapshot.commit) && Number.isSafeInteger(snapshot.generation) && snapshot.generation >= 0,
    'IDENTITY', 'An exact checkout and working-copy generation are required');
  const sourceRepository = repository(snapshot.repository);
  const sourceFiles = await verifyFiles(snapshot.files);
  const treeSha256 = await fileTreeHash(sourceFiles);
  requireValue(HASH.test(snapshot.treeSha256) && snapshot.treeSha256 === treeSha256, 'HASH', 'Source snapshot digest mismatch');
  const descriptor = sourceFiles.find(file => file.path === 'modstudio.project.json');
  requireValue(!!descriptor, 'PROJECT', 'Open the directory containing modstudio.project.json');
  const project = readProject(descriptor.bytes);
  const profile = strategicProfile(project, profileId);
  requireValue(snapshot.projectId === project.id, 'PROJECT', 'Snapshot project identity differs from its descriptor');
  identifier(saveId); identifier(runId);
  requireValue(['play', 'debug', 'validate'].includes(mode), 'MODE', 'Unknown runtime mode');
  requireCurrentBuild(snapshot, build);
  requireValue(build.projectSha256 === descriptor.sha256, 'BUILD', 'Project descriptor differs from the built descriptor');
  const receiptBytes = bytesOf(pipelineReceipt);
  requireValue(await sha256(receiptBytes) === build.pipeline?.receiptSha256, 'HASH', 'Pipeline receipt digest mismatch');
  const receipt = JSON.parse(decoder.decode(receiptBytes));
  requireValue(HASH.test(build.archive?.sha256) && receipt.sourceArchiveSHA256 === build.archive.sha256 &&
    receipt.sourceArchiveBytes === build.archive.size, 'BUILD', 'Staged archive identity differs from its source pipeline receipt');
  requireValue(receipt.missionSourceGate === build.pipeline.missionSourceGate, 'BUILD', 'Pipeline gate was altered');
  const diagnostic = build.pipeline.exitCode !== 0 || receipt.missionSourceGate !== 'PASS_RUNTIME_UNVERIFIED';
  requireValue(!diagnostic || allowDiagnostic === true, 'INCOMPLETE_GAME', 'This artifact is diagnostic; its complete-game source gate has not passed');
  requireValue([0, 3].includes(build.pipeline.exitCode), 'BUILD', 'A failed build cannot be launched');
  const gameFiles = await verifyFiles(stagedFiles);
  requireValue(await fileTreeHash(gameFiles) === build.contentTreeSha256, 'HASH', 'Staged content digest mismatch');
  const mounted = [];
  for (const file of gameFiles) {
    const mapping = project.runtime.content.mappings.find(root => under(file.path, root.from));
    requireValue(!!mapping, 'BUILD', `Unmapped file in staged runtime content: ${file.path}`);
    mounted.push({ ...file, path: mapping.to + file.path.slice(mapping.from.length) });
  }
  requireValue(['stock', 'modlab'].includes(engine?.variant) && COMMIT.test(engine.upstream?.commit) &&
    HASH.test(engine.wasmSha256) && HASH.test(engine.factorySha256), 'ENGINE', 'An exact WASM engine build identity is required');
  const version = /^([0-9]+)\.([0-9]+)(?:\.([0-9]+))?$/;
  const actual = version.exec(engine.version ?? ''), minimum = version.exec(project.runtime.minimumExtendedVersion ?? '');
  requireValue(actual && minimum, 'ENGINE', 'Engine and project versions must be explicit');
  const actualParts = actual.slice(1).map(x => Number(x ?? 0)), minimumParts = minimum.slice(1).map(x => Number(x ?? 0));
  let versionOK = true;
  for (let i = 0; i < 3; i++) {
    if (actualParts[i] === minimumParts[i]) continue;
    versionOK = actualParts[i] > minimumParts[i]; break;
  }
  requireValue(versionOK, 'ENGINE', 'The selected engine is older than this project requires');
  requireValue(engine.variant === 'modlab' || mode === 'play', 'MODE', 'Debugging and validation require ModLab');
  const stockFiles = await verifyFiles(engineFiles);
  requireValue(await fileTreeHash(stockFiles) === engine.resourceTreeSha256, 'HASH', 'Engine resource digest mismatch');
  for (const file of stockFiles) requireValue(project.runtime.engineResourceRoots.some(root => under(file.path, root)),
    'ENGINE', `Resource is outside the engine-distributed roots: ${file.path}`);
  mounted.push(...stockFiles); pathsDoNotCollide(mounted);
  const saves = await verifyFiles(saveFiles, { allowEmpty: true });
  for (const file of saves) requireValue(!file.path.includes('/') && /\.(?:a?sav)$/.test(file.path), 'SAVE', 'Only selected native save files may enter the save directory');
  if (resumeSelection !== null) {
    requireValue(mode === 'play' && engine.variant === 'stock' && saves.length === 1 &&
      saves[0].path === resumeSelection.path && saves[0].sha256 === resumeSelection.sha256,
      'SAVE', 'Resume requires exactly the selected verified save in an isolated campaign');
  }
  const profileScoped = Array.isArray(project.runtime.strategicProfiles) && project.runtime.strategicProfiles.length > 1;
  const expectedMods = [project.runtime.activeMaster, ...(profile.overlayMod ? [profile.overlayMod] : [])];
  if (profileScoped && resumeSelection !== null)
    requireProfileModSet(modIdsFromSave(saves[0].bytes), expectedMods, 'SAVE', 'Selected save');
  requireValue(mounted.some(file => file.path === `user/mods/${project.runtime.activeMaster}/metadata.yml`),
    'PROJECT', 'The staged active master metadata is missing');
  const profileFiles = profile.overlayMod
    ? mounted.filter(file => under(file.path, `user/mods/${profile.overlayMod}`)) : [];
  if (profile.overlayMod) requireValue(profileFiles.some(file => file.path === `user/mods/${profile.overlayMod}/metadata.yml`),
    'PROFILE', 'The selected strategic profile overlay is missing from this build');
  const profileOverlaySha256 = profile.overlayMod ? await fileTreeHash(profileFiles) : null;
  const environment = { LANG: 'en_US.UTF-8' };
  if (mode !== 'play') {
    environment.OXCE_COMPILE_TRACE = '/runtime/diagnostics/compile.jsonl';
    environment.OXCE_CORRELATION_ID = runId;
    if (mode === 'validate') environment.OXCE_VALIDATE_RULESETS = '1';
  }
  const modOptions = [`  - id: ${project.runtime.activeMaster}`, '    active: true'];
  if (profile.overlayMod) modOptions.push(`  - id: ${profile.overlayMod}`, '    active: true');
  const defaultOptions = ['mods:', ...modOptions, 'options:',
    '  playIntro: false', '  lazyLoadResources: true', '  displayWidth: 640', '  displayHeight: 400',
    '  fullscreen: false', '  geoscapeScale: 0', '  customInitialBase: false', '  mute: false', ''].join('\n');
  let options = encoder.encode(defaultOptions);
  if (preferencesFile !== null) {
    options = bytesOf(preferencesFile.bytes);
    requireValue(options.length > 0 && options.length <= 1024 * 1024, 'PREFERENCES', 'Game settings exceed their byte budget');
    requireValue(HASH.test(preferencesFile.sha256) && await sha256(options) === preferencesFile.sha256,
      'HASH', 'Stored game settings digest mismatch');
    if (profileScoped) requireProfileModSet(activeModIdsFromOptions(options), expectedMods, 'PROFILE', 'Stored settings');
  }
  return {
    project, files: mounted.map(file => ({ ...file, bytes: file.bytes.slice() })), saves,
    options, environment,
    args: ['-data', '/runtime/data/', '-user', '/runtime/user/', '-config', '/runtime/config/', '-master', project.runtime.activeMaster, ...(resumeSelection ? ['-continue'] : [])],
    receipt: { format: 'oxce-mod-studio/runtime-session/v0.1', runId, mode, projectId: project.id,
      source: { repository: sourceRepository, commit: snapshot.commit, generation: snapshot.generation, treeSha256 },
      archiveSha256: build.archive.sha256, pipelineReceiptSha256: build.pipeline.receiptSha256,
      engine: structuredClone(engine), saveId, profileId, profileOverlaySha256,
      saveNamespace: profile.overlayMod ? `${project.state.saveNamespace}.${profile.id}` : project.state.saveNamespace,
      ...(resumeSelection ? { resumeSelection: { path: saves[0].path, sha256: saves[0].sha256 } } : {}),
      preferences: { origin: preferencesFile ? 'stored-native-options' : 'defaults', sha256: await sha256(options), variant: engine.variant },
      diagnostic, sourceGate: receipt.missionSourceGate, nativeGameplay: 'NOT_QUALIFIED_BY_LAUNCHER' },
  };
}

export function inspectCompileTrace(bytes, correlationId, mode = 'debug') {
  requireValue(['debug', 'validate'].includes(mode), 'TRACE', 'Trace inspection requires the actual run mode');
  const requiredPhase = mode === 'validate' ? 'validate-rulesets' : 'Game::loadMods';
  const text = decoder.decode(bytes);
  requireValue(text.endsWith('\n'), 'TRACE', 'The compile trace is empty or truncated');
  const events = text.trimEnd().split('\n').map(line => JSON.parse(line));
  requireValue(events.length > 0, 'TRACE', 'The compile trace is empty');
  const stack = [];
  let completedLoader = false;
  for (const [i, event] of events.entries()) {
    requireValue(event.schema === 1 && event.sequence === i + 1 && event.correlation_id === correlationId,
      'TRACE', 'The trace sequence or session identity is incomplete');
    if (event.kind === 'phase-begin') stack.push(event.phase);
    if (event.kind === 'phase-end') {
      requireValue(stack.pop() === event.phase && event.outcome === 'success', 'TRACE', 'A compile phase failed or its boundaries are incomplete');
      if (event.phase === requiredPhase) completedLoader = true;
    }
  }
  requireValue(completedLoader && stack.length === 0, 'TRACE', 'No complete successful engine load was observed');
  return { format: 'oxce-mod-studio/trace-inspection/v0.1', correlationId, mode, requiredPhase,
    events: events.length, completeLoaderTrace: true };
}

function writeFile(FS, path, bytes) {
  FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
  FS.writeFile(path, bytes);
}
function optionalRead(FS, path) {
  // Missing-file errors may call native strerror after EXIT_RUNTIME shutdown.
  // These parent directories are created in preRun; inspect their JS directory
  // entries first rather than constructing an ErrnoError for an optional file.
  const slash = path.lastIndexOf('/');
  if (!FS.readdir(path.slice(0, slash)).includes(path.slice(slash + 1))) return null;
  return FS.readFile(path).slice();
}

/** The supplied factory is the real, trusted Emscripten engine, never an emulator stub. */
export async function createRuntimeSession({ factory, prepared, canvas, wasmBinary, locateFile,
  onState = () => {}, onOutput = () => {} }) {
  requireValue(typeof factory === 'function', 'ENGINE', 'A compiled engine factory is required');
  requireValue(verifiedFactories.get(factory) === prepared.receipt.engine.factorySha256,
    'HASH', 'Load and verify the actual engine factory bytes before creating a session');
  requireValue(await sha256(wasmBinary) === prepared.receipt.engine.wasmSha256, 'HASH', 'WASM binary digest mismatch');
  let state = 'loading', runtime, settle, settled = false;
  const finished = new Promise(resolve => { settle = resolve; });
  const output = [];
  function setState(next) { state = next; onState(next); }
  function log(channel, message) {
    const row = { channel, message: String(message) };
    output.push(row); if (output.length > 2000) output.shift(); onOutput(row);
  }
  async function capture() {
    requireValue(!!runtime?.FS, 'ENGINE', 'The engine filesystem is not ready');
    const { FS } = runtime, saveRoot = `/runtime/user/${prepared.project.runtime.activeMaster}`;
    const saves = [];
    for (const name of FS.readdir(saveRoot)) {
      if (name === '.' || name === '..') continue;
      if (!/\.(?:a?sav)$/.test(name)) continue;
      relativePath(name);
      const path = `${saveRoot}/${name}`, stat = FS.stat(path);
      if (!FS.isFile(stat.mode)) continue;
      const bytes = FS.readFile(path).slice();
      saves.push({ path: name, sha256: await sha256(bytes), bytes });
    }
    const trace = optionalRead(FS, '/runtime/diagnostics/compile.jsonl');
    const logBytes = optionalRead(FS, '/runtime/user/openxcom.log');
    const optionBytes = optionalRead(FS, '/runtime/config/options.cfg');
    requireValue(!optionBytes || optionBytes.length <= 1024 * 1024, 'PREFERENCES', 'Game settings exceed their byte budget');
    const preferences = optionBytes ? { bytes: optionBytes, sha256: await sha256(optionBytes) } : null;
    return { saves, preferences, trace, log: logBytes, output: structuredClone(output), receipt: structuredClone(prepared.receipt) };
  }
  function complete(exitCode, error) {
    if (settled) return;
    settled = true;
    queueMicrotask(async () => {
      try {
        const result = await capture();
        result.exitCode = exitCode; result.error = error ? String(error) : null;
        if (prepared.receipt.mode !== 'play') {
          try {
            requireValue(result.trace !== null, 'TRACE', 'The observer did not produce a readable trace');
            result.traceInspection = inspectCompileTrace(result.trace, prepared.receipt.runId, prepared.receipt.mode);
          } catch (traceError) { result.traceError = String(traceError); }
        }
        setState(error || exitCode !== 0 || result.traceError ? 'failed' : 'exited'); settle(result);
      } catch (captureError) { setState('failed'); settle({ exitCode, error: String(error ?? captureError), output }); }
    });
  }
  setState('loading');
  try {
    runtime = await factory({
      // Emscripten resolves its WASM filename even when wasmBinary is supplied.
      // A standalone Blob/data module cannot use import.meta.url as a URL base.
      canvas, wasmBinary, locateFile: locateFile ?? (name => name), noInitialRun: true,
      print: message => log('stdout', message), printErr: message => log('stderr', message),
      preRun: [module => {
        requireValue(module.FS && module.ENV, 'ENGINE', 'The engine must export FS and ENV before preRun');
        for (const root of ['/runtime/data', '/runtime/user/mods', '/runtime/config', '/runtime/diagnostics',
          `/runtime/user/${prepared.project.runtime.activeMaster}`]) module.FS.mkdirTree(root);
        for (const file of prepared.files) writeFile(module.FS, `/runtime/${file.path}`, file.bytes);
        for (const file of prepared.saves) writeFile(module.FS, `/runtime/user/${prepared.project.runtime.activeMaster}/${file.path}`, file.bytes);
        writeFile(module.FS, '/runtime/config/options.cfg', prepared.options);
        for (const key of ['OXCE_COMPILE_TRACE', 'OXCE_CORRELATION_ID', 'OXCE_VALIDATE_RULESETS']) delete module.ENV[key];
        Object.assign(module.ENV, prepared.environment);
      }],
      onExit: code => complete(code, null), onAbort: reason => complete(null, reason),
    });
    requireValue(typeof runtime.callMain === 'function' && runtime.FS, 'ENGINE', 'The engine did not export its runtime interface');
    if (!settled) setState('ready');
  } catch (error) { setState('failed'); throw error; }
  return {
    get state() { return state; }, finished, capture,
    start() {
      requireValue(state === 'ready', 'LIFECYCLE', 'This runtime may be started exactly once');
      setState('running');
      try { runtime.callMain(prepared.args); }
      catch (error) {
        // Emscripten may surface ExitStatus during normal teardown; onExit remains authoritative.
        if (!settled) complete(null, error);
      }
      // Asyncify's initial return is not program completion. Wait for onExit/onAbort.
    },
  };
}
/** Progress reports are not proof of offline control. Derive presentation
 * from the current registration/controller state, not message delivery order. */
export function offlineStatus({ controlled = false, active = false, waiting = false, progress, failure = false } = {}) {
  if (waiting) return 'Update ready · reopen after playing';
  if (controlled && active) return 'Offline ready';
  if (failure) return 'Online · offline setup incomplete';
  if (progress && Number.isSafeInteger(progress.complete) && Number.isSafeInteger(progress.total) &&
      progress.total > 0 && progress.complete >= 0 && progress.complete <= progress.total) {
    return 'Preparing offline access · ' + progress.complete + '/' + progress.total;
  }
  return 'Preparing offline access';
}


