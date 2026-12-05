/* SPDX-License-Identifier: GPL-3.0-or-later */
import { prepareRuntime, createRuntimeSession, loadEngineFactory, sha256, relativePath } from './runtime-host.mjs';
import { openRepository } from './workspace/index.mjs';
import { openIndexedStore } from './workspace/indexeddb.mjs';

const $ = id => document.getElementById(id);
const base = new URL('./', location.href), decoder = new TextDecoder('utf-8', { fatal: true });
let release, sourceManifest, build, project, workspace, store, session, mode, selectedSaveId;
let sessionHashes = new Map(), latestCapture, syncing = false, saveConflict = false, saveTimer;
let preparing = false, pipelineReceipt, gameFiles, activePrepared;
let finalizing = false, persistence = Promise.resolve();
const output = [];

function showError(error) { $('error').textContent = error?.message ?? String(error); $('error').hidden = false; }
function clearError() { $('error').hidden = true; $('error').textContent = ''; }
function status(text) { $('status').textContent = text; }
function localURL(path, parent = base) {
  relativePath(path);
  const url = new URL(path.split('/').map(encodeURIComponent).join('/'), parent);
  if (url.origin !== base.origin || !url.href.startsWith(base.href) || url.search || url.hash) throw new Error('A release resource is outside this app');
  return url;
}
async function fetchChecked(entry, parent = base) {
  if (!entry || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 512 * 1024 * 1024) throw new Error('Invalid release file identity');
  const response = await fetch(localURL(entry.url, parent), { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error(`Could not load a required release file (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== entry.size || await sha256(bytes) !== entry.sha256) throw new Error('A release file failed its integrity check. Reload after the download has completed.');
  return bytes;
}
async function checkedJSON(entry, parent) { return JSON.parse(decoder.decode(await fetchChecked(entry, parent))); }
async function hydrate(entries, parent) {
  if (!Array.isArray(entries) || entries.length > 16384) throw new Error('Invalid release file count');
  const result = Array(entries.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, entries.length) }, async () => {
    while (next < entries.length) { const i = next++; result[i] = { ...entries[i], bytes: await fetchChecked(entries[i], parent) }; }
  }));
  return result;
}
function appendOutput(row) {
  output.push(`${row.channel}: ${row.message}`); if (output.length > 300) output.shift();
  $('log').textContent = output.join('\n');
}
function isBusy() { return preparing || finalizing || session && !['exited', 'failed'].includes(session.state); }
function controls() {
  const has = id => release?.engines?.some(engine => engine.id === id);
  const diagnosticAllowed = !build || build.pipeline.exitCode === 0 && build.pipeline.missionSourceGate === 'PASS_RUNTIME_UNVERIFIED' || $('allow-diagnostic').checked;
  $('prepare-stock').disabled = !workspace || isBusy() || !has('stock') || !diagnosticAllowed;
  $('prepare-debug').disabled = !workspace || isBusy() || !has('modlab') || !diagnosticAllowed;
  $('prepare-validate').disabled = !workspace || isBusy() || !has('modlab') || !diagnosticAllowed;
  $('save-id').disabled = !!isBusy();
  $('import-save').disabled = !workspace || !!isBusy();
  $('export-saves').disabled = !workspace;
  $('allow-diagnostic').disabled = !!isBusy();
}
function campaign() {
  const id = $('save-id').value;
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) throw new Error('Use a campaign name with lowercase letters, numbers, dots, underscores or dashes.');
  return id;
}
function namespace(id) { return `${project.state.saveNamespace}.${id}`; }
async function selectedSaves(id) {
  const entries = await workspace.listSaves(namespace(id)), files = [];
  for (const entry of entries) {
    const saved = await workspace.readSave(namespace(id), entry.name);
    if (saved) files.push({ path: entry.name, ...saved });
  }
  return files;
}
function download(name, bytes, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type })), anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function persistCapture(capture) {
  const next = persistence.then(() => persistOneCapture(capture));
  persistence = next.catch(() => {});
  return next;
}
async function persistOneCapture(capture) {
  latestCapture = capture;
  $('export-diagnostics').disabled = false;
  if (saveConflict) return;
  let changed = 0;
  for (const file of capture.saves) {
    const prior = sessionHashes.get(file.path) ?? null;
    if (prior === file.sha256) continue;
    try { await workspace.writeSave(namespace(selectedSaveId), file.path, file.bytes, { expectedSha256: prior }); }
    catch (error) {
      saveConflict = true;
      $('save-status').textContent = 'Save conflict — export your current saves before leaving.';
      throw new Error('Another session changed this campaign’s saved games. Your current saves remain in this session. Use “Export saved games” to keep them before closing this page.');
    }
    sessionHashes.set(file.path, file.sha256); changed++;
  }
  if (changed) $('save-status').textContent = `Saved in this browser at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}
async function syncSaves() {
  if (!session || syncing || !['running', 'ready'].includes(session.state)) return;
  syncing = true;
  try { await persistCapture(await session.capture()); }
  catch (error) { showError(error); }
  finally { syncing = false; }
}

async function prepare(engineId, requestedMode) {
  if (isBusy()) return;
  clearError(); preparing = true; mode = requestedMode; controls();
  try {
    selectedSaveId = campaign(); saveConflict = false; latestCapture = null;
    $('save-status').textContent = ''; $('start-runtime').hidden = true;
    $('runtime-title').textContent = engineId === 'stock' ? 'OXCE · play' : mode === 'validate' ? 'ModLab · validate' : 'ModLab · play & inspect';
    status('Loading the engine and verifying this project’s build…');
    const entry = release.engines.find(item => item.id === engineId);
    const engineBase = new URL('./', localURL(entry.manifest.url));
    const engine = await checkedJSON(entry.manifest);
    const snapshot = await workspace.snapshot();
    const saves = await selectedSaves(selectedSaveId);
    sessionHashes = new Map(saves.map(file => [file.path, file.sha256]));
    const resources = await hydrate(engine.resources, engineBase);
    activePrepared = await prepareRuntime({ snapshot, build, pipelineReceipt, stagedFiles: gameFiles,
      engine: engine.identity, engineFiles: resources, saveFiles: saves, saveId: selectedSaveId,
      runId: crypto.randomUUID(), mode, allowDiagnostic: $('allow-diagnostic').checked });
    const [factoryBytes, wasmBinary] = await Promise.all([
      fetchChecked(engine.factory, engineBase), fetchChecked(engine.wasm, engineBase)]);
    const factory = await loadEngineFactory({ bytes: factoryBytes, expectedSha256: engine.identity.factorySha256 });
    session = await createRuntimeSession({ factory, prepared: activePrepared, canvas: $('canvas'), wasmBinary,
      locateFile: name => localURL(name, engineBase).href, onOutput: appendOutput,
      onState: state => {
        if (state === 'exited' || state === 'failed') finalizing = true;
        if (state === 'ready') status('Ready. Start when you want to enable game audio and input.');
        if (state === 'running') status(mode === 'validate' ? 'The engine is validating this project…' : 'Game running. Use the game’s Save menu or F5 to save your progress.');
        controls();
      } });
    $('session-detail').textContent = `${engine.identity.variant} ${engine.identity.version} · ${snapshot.commit.slice(0, 12)} · campaign ${selectedSaveId}`;
    $('start-runtime').textContent = mode === 'validate' ? 'Run validation' : 'Start game & audio';
    $('start-runtime').hidden = false;
    session.finished.then(async result => {
      clearInterval(saveTimer); $('start-runtime').hidden = true;
      try { if (result.saves) await persistCapture(result); }
      catch (error) { showError(error); }
      if (result.error || result.exitCode !== 0 || result.traceError) {
        status('This run needs attention. Your captured saves and diagnostics can be exported.');
        showError(result.error || result.traceError || `The engine exited with status ${result.exitCode}.`);
      } else status(mode === 'validate' ? 'Validation complete. The engine loaded the project successfully.' : 'Session ended. Your saved games are kept in this browser.');
      finalizing = false; controls();
    }).catch(showError);
  } catch (error) { finalizing = false; status('The project could not be started.'); showError(error); }
  finally { preparing = false; controls(); }
}

$('prepare-stock').addEventListener('click', () => prepare('stock', 'play'));
$('prepare-debug').addEventListener('click', () => prepare('modlab', 'debug'));
$('prepare-validate').addEventListener('click', () => prepare('modlab', 'validate'));
$('allow-diagnostic').addEventListener('change', controls);
$('start-runtime').addEventListener('click', () => {
  try {
    $('start-runtime').hidden = true; $('empty-stage').hidden = true; $('game-stage').hidden = mode === 'validate';
    $('fullscreen').hidden = mode === 'validate';
    session.start(); $('canvas').focus();
    saveTimer = setInterval(syncSaves, 2000);
  } catch (error) { showError(error); }
});
$('fullscreen').addEventListener('click', () => $('canvas').requestFullscreen().catch(showError));
$('export-saves').addEventListener('click', async () => {
  try {
    const files = session && ['running', 'ready'].includes(session.state) ? (await session.capture()).saves :
      latestCapture?.receipt.saveId === campaign() ? latestCapture.saves : await selectedSaves(campaign());
    if (!files.length) throw new Error('There are no saved games in this campaign yet. Save inside the game first.');
    // Export ordinary native files individually; their contents are never rewritten.
    for (const file of files) download(file.path, file.bytes);
    $('save-status').textContent = `Exported ${files.length} native save file${files.length === 1 ? '' : 's'}.`;
  } catch (error) { showError(error); }
});
$('import-save').addEventListener('change', async event => {
  try {
    const file = event.target.files[0]; if (!file) return;
    relativePath(file.name);
    if (file.name.includes('/') || !/\.(?:a?sav)$/.test(file.name) || file.size > 128 * 1024 * 1024) throw new Error('Select a native .sav or .asav file.');
    await workspace.writeSave(namespace(campaign()), file.name, new Uint8Array(await file.arrayBuffer()), { expectedSha256: null });
    $('save-status').textContent = 'Save imported. Open it from the game’s Load menu.';
  } catch (error) { showError(error.code === 'SOURCE_CONFLICT' ? new Error('A save with that name already exists. Choose a new campaign to import it without overwriting your existing save.') : error); }
  finally { event.target.value = ''; }
});
$('export-diagnostics').addEventListener('click', async () => {
  try {
    const capture = session && ['ready', 'running'].includes(session.state) ? await session.capture() : latestCapture;
    if (!capture) throw new Error('No run has produced diagnostics yet.');
    const report = { ...capture, saves: capture.saves.map(({ path, sha256 }) => ({ path, sha256 })),
      log: capture.log ? decoder.decode(capture.log) : null, trace: capture.trace ? decoder.decode(capture.trace) : null };
    download(`oxce-${capture.receipt.runId}.json`, JSON.stringify(report, null, 2), 'application/json');
  } catch (error) { showError(error); }
});
window.addEventListener('beforeunload', event => {
  if (session?.state === 'running' || saveConflict) { event.preventDefault(); event.returnValue = ''; }
});

async function offlineSetup() {
  $('offline-state').textContent = navigator.onLine ? 'Online' : 'Offline';
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    const show = () => { $('offline-state').textContent = registration.waiting ? 'Update ready · reopen after playing' : navigator.serviceWorker.controller ? 'Offline ready' : 'Preparing offline access'; };
    show(); navigator.serviceWorker.addEventListener('controllerchange', show);
    registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', show));
    window.addEventListener('online', show); window.addEventListener('offline', show);
  } catch { $('offline-state').textContent = 'Online · offline setup unavailable'; }
}

try {
  const response = await fetch('./release.json', { credentials: 'omit', redirect: 'error', cache: 'no-cache' });
  if (!response.ok) throw new Error('This app has no complete runtime release yet.');
  release = await response.json();
  if (release.format !== 'oxce-workshop/release/v1' || !Array.isArray(release.engines)) throw new Error('Unsupported workshop release');
  sourceManifest = await checkedJSON(release.sourceSnapshot);
  build = await checkedJSON(release.gameBuild);
  const contentBase = new URL('./', localURL(release.gameBuild.url));
  const sourceFiles = await hydrate(sourceManifest.files, new URL('./', localURL(release.sourceSnapshot.url)));
  pipelineReceipt = await fetchChecked(build.pipelineReceipt, contentBase);
  gameFiles = await hydrate(build.files, contentBase);
  project = JSON.parse(decoder.decode(sourceFiles.find(file => file.path === 'modstudio.project.json').bytes));
  store = await openIndexedStore();
  workspace = await openRepository({ store, projectId: project.id, repository: sourceManifest.repository,
    commit: sourceManifest.commit, files: sourceFiles, origin: 'published-project-snapshot' });
  $('project-name').textContent = project.name;
  $('project-description').textContent = 'An original example game for the OXCE tool suite. Play it, inspect it, and make it your own.';
  $('revision').textContent = sourceManifest.commit.slice(0, 12);
  $('diagnostic-notice').hidden = build.pipeline.exitCode === 0 && build.pipeline.missionSourceGate === 'PASS_RUNTIME_UNVERIFIED';
  if (release.studio?.url) {
    const url = new URL(release.studio.url, base);
    if (url.protocol !== 'https:' && url.origin !== base.origin) throw new Error('Invalid Studio entry point');
    $('open-studio').href = url.href; $('open-studio').hidden = false; $('studio-status').hidden = true;
  }
  for (const target of release.nativeDownloads ?? []) {
    const link = document.createElement('a'); link.href = localURL(target.url).href; link.textContent = target.label; link.download = '';
    $('native-downloads').append(link);
  }
  store.subscribe(async event => {
    if (event.table !== 'source' || !activePrepared) return;
    const current = await workspace.snapshot();
    if (current.treeSha256 !== activePrepared.receipt.source.treeSha256) $('session-detail').textContent += ' · Source has changed. Rebuild before the next run.';
  });
  status(release.engines.length ? 'Choose OXCE to play or ModLab to inspect the same project.' : 'No engine build is included in this release.');
  controls(); offlineSetup();
} catch (error) { status('The workshop could not open this project.'); $('offline-state').textContent = 'Unavailable'; showError(error); controls(); }
