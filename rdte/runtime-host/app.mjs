/* SPDX-License-Identifier: GPL-3.0-or-later */
import { requireCurrentBuild, prepareRuntime, createRuntimeSession, loadEngineFactory, sha256, relativePath, offlineStatus, copySaveForResume, listNativeSaveNamespaces } from './runtime-host.mjs';
import { readLaunchIntent, requireLaunchBinding, validLaunchProbe, answerLaunchProbe } from './studio-launch-contract.mjs';
import { openRepository, openStoredRepository, adoptCleanRepositorySnapshot } from './workspace/index.mjs';
import { openIndexedStore } from './workspace/indexeddb.mjs';

import { planCedarDelivery } from './cedar-delivery.mjs';
import { fetchLocalBundle, createBundleLoader, campaignStorage, savesForExport } from './local-build.mjs';
import { mountCairnIntro } from './cairn-intro.mjs';
import { LIMITS } from './portable-files.mjs';
import { createPerformanceTrace } from './performance-trace.mjs';
import { bindTouchTextInput } from './touch-text-input.mjs';
import { observeBrowserHost, createLoadFeedback, createToasts, classifyRuntimeMessage, probeWebGL, describeSessionEnd, bindGameViewport } from './host-feedback.mjs';
import { releaseFileLoadError, isStaleShellCandidate, checkForNewerRelease, loadNewVersion, bindStaleShellRecovery } from './stale-shell.mjs';

const $ = id => document.getElementById(id);
const trace = createPerformanceTrace();
const finishOpen = trace.start('open-workspace');
const touchText = bindTouchTextInput(document);
const feedback = createLoadFeedback(document);
function openRuntimeLog() {
  $('runtime-details').open = true; $('runtime-details').scrollIntoView({ block: 'nearest' });
}
const toasts = createToasts(document, globalThis, { onViewLog: openRuntimeLog });
const gameViewport = bindGameViewport($('canvas'), $('game-stage'));
// Live Cairn intro globe in the monitor screen. The mount swallows its
// own failures; on any of them the static hero art stays as shipped.
mountCairnIntro($('empty-stage')).catch(() => {});
let sessionStarted = false;
function describeHost() {
  const observation = observeBrowserHost(window);
  $('host-summary').textContent = 'Browser capabilities · ' + observation.host.join(', ') +
    ' · Physical keyboard: unknown';
  $('game-container').dataset.touchPreferred = String(observation.touchPreferred);
  gameViewport.refresh();
}
describeHost();
window.addEventListener('resize', describeHost);
window.visualViewport?.addEventListener('resize', describeHost);
window.matchMedia?.('(orientation: landscape)')?.addEventListener?.('change', () => {
  if (document.body.dataset.gameActive === 'true') requestAnimationFrame(() => $('game-stage').scrollIntoView({ block: 'center', behavior: 'instant' }));
});
const base = new URL('./', location.href), decoder = new TextDecoder('utf-8', { fatal: true });
let launchIntent=null, launchReady=false, finishLaunchCheck;
const launchCheck=new Promise(resolve=>{finishLaunchCheck=resolve;});
window.addEventListener('message',event=>{
  if(window.parent===window||event.source!==window.parent||event.ports.length!==1||!validLaunchProbe(event.data))return;
  const probe=event.data,port=event.ports[0];
  launchCheck.then(ok=>{
    const ack=answerLaunchProbe(probe,launchIntent,ok);
    // The verified parent probe distinguishes an embedded Studio launch from
    // standalone navigation or an unacknowledged fragment. This is UI context,
    // not authentication or a new grant of launch authority.
    if(ack.accepted){
      $('open-studio').hidden=true;
      $('open-studio').after($('studio-status'));
      $('studio-status').hidden=false;
      $('studio-status').textContent='Bound Studio launch. Edit the project in Studio, then rebuild before playing changes.';
    }
    port.postMessage(ack);port.close();
  });
});
let release, sourceManifest, build, project, workspace, store, session, mode, selectedSaveId;
let localBuild = null, localContext = false;
const bundleLoader = createBundleLoader();
let sessionNamespace;
let sessionHashes = new Map(), latestCapture, syncing = false, saveConflict = false, saveTimer;
let copyingSave = false, saveListGeneration = 0, saveEntries = [];
let preparing = false, pipelineReceipt, gameFiles, activePrepared;
let finalizing = false, persistence = Promise.resolve();
let pendingSync = Promise.resolve();
let preferenceNamespace, preferenceHash = null, preferenceConflict = false;
const output = [];

const staleRecovery = bindStaleShellRecovery(document, { onRecover: () => loadNewVersion({
  serviceWorker: navigator.serviceWorker, cacheStorage: globalThis.caches,
  reload: () => location.reload() }) });
let staleCheckGeneration = 0;
// A release-file 404 earns a recovery offer only when a cache-bypassing
// probe confirms the server now serves a different release (see
// stale-shell.mjs). Every other failure keeps the plain error below.
async function offerStaleRecovery(error, generation) {
  if (!isStaleShellCandidate(error)) return;
  const verdict = await checkForNewerRelease({ currentRelease: release, base });
  if (verdict === 'stale' && generation === staleCheckGeneration) staleRecovery.offer();
}
function showError(error) {
  const generation = ++staleCheckGeneration;
  staleRecovery.hide();
  const message = error?.message ?? String(error);
  $('error').textContent = /shaderSource|WebGLShader|WebGL.*context/i.test(message)
    ? message + ' · Browser graphics could not start. Try another browser or an available native download.' : message;
  $('error').hidden = false;
  void offerStaleRecovery(error, generation);
}
function clearError() { ++staleCheckGeneration; staleRecovery.hide(); $('error').hidden = true; $('error').textContent = ''; }
function status(text) { $('status').textContent = text; }
function showSessionEnd(presentation, pending = false) {
  document.body.dataset.gameActive = 'false';
  $('game-stage').hidden = true; $('empty-stage').hidden = true; $('fullscreen').hidden = true;
  $('session-end').hidden = false; $('session-end').dataset.state = presentation.kind;
  $('session-end-title').textContent = presentation.title; $('session-end-detail').textContent = presentation.detail;
  $('return-to-workshop').disabled = pending; $('session-end-export').disabled = pending;
  $('session-end-saves').disabled = pending;
  if (document.fullscreenElement === $('game-container')) {
    document.exitFullscreen?.().catch(() => {});
  }
  if (!pending) $('session-end-title').focus({ preventScroll: true });
}
$('return-to-workshop').addEventListener('click', () => {
  const button = $(mode === 'validate' ? 'prepare-validate' : mode === 'debug' ? 'prepare-debug' : 'prepare-stock');
  button.scrollIntoView({ block: 'center' }); button.focus();
});
$('session-end-saves').addEventListener('click', () => {
  $('library-tools').open = true;
  $('saved-games').scrollIntoView({ block: 'center' });
  $($('saved-slot').disabled ? 'save-id' : 'saved-slot').focus();
});
$('session-end-export').addEventListener('click', () => exportSaves(sessionNamespace));
function localURL(path, parent = base) {
  relativePath(path);
  const url = new URL(path.split('/').map(encodeURIComponent).join('/'), parent);
  if (url.origin !== base.origin || !url.href.startsWith(base.href) || url.search || url.hash) throw new Error('A release resource is outside this app');
  return url;
}
async function fetchChecked(entry, parent = base) {
  if (!entry || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 512 * 1024 * 1024) throw new Error('Invalid release file identity');
  const response = await fetch(localURL(entry.url, parent), { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw releaseFileLoadError({ status: response.status, url: entry.url });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const measured = await sha256(bytes);
  if (bytes.length !== entry.size || measured !== entry.sha256) {
    console.error('Release file integrity mismatch', JSON.stringify({ file: entry.url,
      expectedBytes: entry.size, receivedBytes: bytes.length,
      expectedSha256: entry.sha256, receivedSha256: measured,
      contentType: response.headers.get('content-type') }));
    throw new Error(`The downloaded file does not match this release: ${entry.url} (${bytes.length} of ${entry.size} expected bytes).`);
  }
  return bytes;
}
async function checkedJSON(entry, parent) { return JSON.parse(decoder.decode(await fetchChecked(entry, parent))); }
async function hydrate(entries, parent, progress = () => {}, phase = 'files') {
  const finish = trace.start(phase);
  if (!Array.isArray(entries) || entries.length > 16384) throw new Error('Invalid release file count');
  const result = Array(entries.length); let next = 0, complete = 0;
  progress(0, entries.length);
  try {
    await Promise.all(Array.from({ length: Math.min(8, entries.length) }, async () => {
      while (next < entries.length) { const i = next++; result[i] = { ...entries[i], bytes: await fetchChecked(entries[i], parent) }; progress(++complete, entries.length); }
    }));
    finish({ files: result.length, bytes: result.reduce((n, f) => n + f.bytes.length, 0) });
    return result;
  } catch (error) { finish({ files: complete, outcome: 'failed' }); throw error; }
}
function appendOutput(row) {
  // Severity comes from classifyRuntimeMessage: the patterns the old counter
  // bar matched now split into error/warning toasts, unflagged stderr rows
  // surface as info, and plain stdout chatter is debug — kept in the log
  // only. Every row still lands in the log below.
  const level = classifyRuntimeMessage(row);
  if (level !== 'debug') toasts.show(level, row.message);
  output.push(`${row.channel}: ${row.message}`); if (output.length > 300) output.shift();
  $('log').textContent = output.join('\n');
}
$('view-runtime-log').addEventListener('click', openRuntimeLog);
function isBusy() { return bundleLoader.busy || copyingSave || preparing || finalizing || session && !['exited', 'failed'].includes(session.state); }
function controls() {
  const has = id => release?.engines?.some(engine => engine.id === id);
  const allowed = mode => launchReady && (!launchIntent || launchIntent.mode === mode);
  const diagnosticAllowed = !build || build.pipeline.exitCode === 0 && build.pipeline.missionSourceGate === 'PASS_RUNTIME_UNVERIFIED' || $('allow-diagnostic').checked;
  $('prepare-stock').disabled = !allowed('play') || !workspace || isBusy() || !has('stock') || !diagnosticAllowed;
  $('prepare-debug').disabled = !allowed('debug') || !workspace || isBusy() || !has('modlab') || !diagnosticAllowed;
  $('prepare-validate').disabled = !allowed('validate') || !workspace || isBusy() || !has('modlab') || !diagnosticAllowed;
  $('save-id').disabled = !launchReady || !!isBusy();
  $('strategic-profile').disabled = !launchReady || !!isBusy();
  $('import-save').disabled = !launchReady || !workspace || !!isBusy();
  $('export-saves').disabled = !launchReady || !workspace || bundleLoader.busy || preparing || finalizing;
  $('save-source').disabled = !!isBusy();
  $('allow-diagnostic').disabled = !launchReady || !!isBusy();
  $('saved-campaign').disabled = !launchReady || !!isBusy();
  $('saved-slot').disabled = !launchReady || !!isBusy() || !saveEntries.length;
  $('resume-copy').disabled = $('prepare-stock').disabled || !saveEntries.some(entry => entry.name === $('saved-slot').value);
  if (localContext) $('resume-copy').disabled = true;
  const localDiagnosticAllowed = !localBuild || localBuild.build.pipeline.exitCode === 0 && localBuild.build.pipeline.missionSourceGate === 'PASS_RUNTIME_UNVERIFIED' || $('allow-diagnostic').checked;
  $('prepare-local-stock').disabled = !localBuild || !launchReady || !!isBusy() || !has('stock') || !localDiagnosticAllowed;
  $('prepare-local-debug').disabled = !localBuild || !launchReady || !!isBusy() || !has('modlab') || !localDiagnosticAllowed;
  $('prepare-local-validate').disabled = $('prepare-local-debug').disabled;
  $('local-tools').hidden = !!launchIntent;
  $('local-build-file').disabled = $('local-build-url').disabled = $('local-build-load-url').disabled =
    !launchReady || !!launchIntent || !!isBusy();
}
function campaign() {
  const id = $('save-id').value;
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) throw new Error('Use a campaign name with lowercase letters, numbers, dots, underscores or dashes.');
  return id;
}
function showStrategicProfile() {
  const profiles = project?.runtime?.strategicProfiles ?? [{ id: 'baseline', name: 'Standard expedition',
    summary: 'The current balanced campaign opening.', startingAssets: 'Current starting assets.',
    followOn: 'Current campaign progression.', tradeoff: 'No profile-specific changes.' }];
  const profile = profiles.find(value => value.id === selectedProfile()) ?? profiles[0];
  if (!profile) return;
  $('profile-summary').textContent = profile.summary;
  $('profile-starting-assets').textContent = profile.startingAssets;
  $('profile-follow-on').textContent = profile.followOn;
  $('profile-tradeoff').textContent = profile.tradeoff;
}
function populateStrategicProfiles(value) {
  const profiles = value.runtime?.strategicProfiles ?? [{ id: 'baseline', name: 'Standard expedition',
    summary: 'The current balanced campaign opening.', startingAssets: 'Current starting assets.',
    followOn: 'Current campaign progression.', tradeoff: 'No profile-specific changes.' }];
  const select = $('strategic-profile');
  select.replaceChildren();
  for (const profile of profiles) select.add(new Option(profile.name, profile.id));
  select.value = profiles.some(profile => profile.id === 'baseline') ? 'baseline' : profiles[0]?.id ?? '';
  showStrategicProfile();
}
function saveRoot() { return localContext && localBuild ? localBuild.saveRoot : project.state.saveNamespace; }
function selectedProfile() { return $('strategic-profile').value || 'baseline'; }
function campaignRootForProfile(profileId) {
  const profiles = project?.runtime?.strategicProfiles ?? [];
  const profile = profiles.find(value => value.id === profileId);
  return profile?.overlayMod ? `${saveRoot()}.${profile.id}` : saveRoot();
}
function campaignSaveRoot() { return campaignRootForProfile(selectedProfile()); }
function namespace(id) { return `${campaignSaveRoot()}.${id}`; }
async function startedProfileForCampaign(id) {
  if (!workspace) return null;
  const profiles = project?.runtime?.strategicProfiles ?? [{ id: 'baseline', overlayMod: null }];
  for (const profile of profiles) {
    const entries = await workspace.listSaves(`${campaignRootForProfile(profile.id)}.${id}`);
    if (entries.some(entry => !entry.name.includes('/') && /\.(?:a?sav)$/.test(entry.name))) return profile;
  }
  return null;
}
function selectLibrary(local) {
  localContext = local;
  $('save-source-row').hidden = !localBuild;
  $('save-source').value = local ? 'local' : 'release';
  $('local-build-label').hidden = !local;
  $('resume-help').textContent = local ? 'For a local build, choose Play local build, then Load Game inside the game.' :
    'Keeps the original save unchanged and starts a separate continuation campaign.';
  $('saved-campaign').replaceChildren();
  $('saved-slot').replaceChildren();
  $('save-library-status').textContent = 'Checking saved games…';
  return refreshSavedGames();
}
$('save-source').addEventListener('change', () => {
  if (!isBusy() && localBuild) selectLibrary($('save-source').value === 'local');
});
async function refreshSavedGames() {
  if (!workspace) return;
  const generation = ++saveListGeneration;
  const prior = $('saved-slot').value;
  saveEntries = [];
  $('saved-slot').replaceChildren(); controls();
  try {
    const id = campaign();
    const [namespaces, entries] = await Promise.all([
      listNativeSaveNamespaces(store, project.id, campaignSaveRoot()), workspace.listSaves(namespace(id))
    ]);
    if (generation !== saveListGeneration) return;
    const prefix = campaignSaveRoot() + '.';
    const campaigns = namespaces.map(value => value.slice(prefix.length)).filter(value => /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value));
    const campaignList = $('saved-campaign');
    campaignList.replaceChildren(new Option('Choose a saved campaign', ''));
    for (const name of campaigns) campaignList.add(new Option(name, name));
    campaignList.value = campaigns.includes(id) ? id : '';
    saveEntries = entries.filter(entry => !entry.name.includes('/') && /\.(?:a?sav)$/.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of saveEntries) $('saved-slot').add(new Option(
      entry.name + ' · ' + Math.ceil(entry.size / 1024) + ' KB · revision ' + entry.version, entry.name));
    if (saveEntries.some(entry => entry.name === prior)) $('saved-slot').value = prior;
    $('save-library-status').textContent = saveEntries.length ?
      saveEntries.length + ' saved game(s) in this browser. Earlier revisions of a replaced slot are not retained yet.' :
      'No saved games in this campaign. Save inside the game first.';
    if (!saveEntries.length) $('saved-slot').add(new Option('No saved games', ''));
  } catch (error) {
    if (generation !== saveListGeneration) return;
    $('save-library-status').textContent = 'Could not list saves: ' + error.message;
  } finally { if (generation === saveListGeneration) controls(); }
}
$('save-id').addEventListener('input', () => {
  ++saveListGeneration; saveEntries = []; $('saved-slot').replaceChildren(); controls();
});
$('save-id').addEventListener('change', refreshSavedGames);
$('strategic-profile').addEventListener('change', async () => {
  const requested = selectedProfile();
  // The slot and campaign list belong to the old posture until lookup finishes.
  const generation = ++saveListGeneration;
  saveEntries = [];
  $('saved-slot').replaceChildren();
  $('saved-campaign').replaceChildren();
  controls();
  showStrategicProfile();
  try {
    const locked = await startedProfileForCampaign(campaign());
    if (generation !== saveListGeneration) return;
    if (locked && locked.id !== requested) {
      $('strategic-profile').value = locked.id;
      status(`This campaign is already saved with “${locked.name}”. Its strategic profile is locked.`);
    }
  } catch (error) {
    if (generation !== saveListGeneration) return;
    showError(error);
  }
  showStrategicProfile();
  refreshSavedGames();
});
$('saved-campaign').addEventListener('change', () => {
  if (!$('saved-campaign').value) return;
  $('save-id').value = $('saved-campaign').value; refreshSavedGames();
});
$('saved-slot').addEventListener('change', controls);
$('resume-copy').addEventListener('click', async () => {
  if (isBusy() || $('resume-copy').disabled) return;
  const entry = saveEntries.find(value => value.name === $('saved-slot').value);
  if (!entry) return;
  copyingSave = true; controls(); clearError();
  let selected;
  try {
    const snapshot = await workspace.snapshot();
    await requireLaunchBinding(launchIntent, snapshot, 'play');
    requireCurrentBuild(snapshot, build);
    const newId = 'resume-' + crypto.randomUUID();
    selected = await copySaveForResume(workspace, {
      sourceNamespace: namespace(campaign()), targetNamespace: namespace(newId),
      name: entry.name, expectedSha256: entry.sha256
    });
    $('save-id').value = newId;
    status('Continuation copy created. The original saved game is unchanged.');
  } catch (error) { showError(error); }
  finally { copyingSave = false; controls(); }
  if (selected) {
    // All runtime input checks still apply; only the selected native save is mounted.
    await prepare('stock', 'play', { resumeSelection: selected });
  }
  await refreshSavedGames();
});
async function selectedSaves(key) {
  const entries = await workspace.listSaves(key), files = [];
  for (const entry of entries) {
    const saved = await workspace.readSave(key, entry.name);
    if (saved) files.push({ path: entry.name, ...saved });
  }
  return files;
}
function download(name, bytes, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type })), anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function downloadArtifact(target, button) {
  const label = button.textContent;
  button.disabled = true;
  try {
    let bytes;
    if (target.parts) {
      if (!Number.isSafeInteger(target.size) || target.size < 0 || target.size > 256 * 1024 * 1024 ||
        !Array.isArray(target.parts) || target.parts.length > 32) throw new Error('Invalid download manifest');
      bytes = new Uint8Array(target.size); let offset = 0;
      for (const [i, part] of target.parts.entries()) {
        button.textContent = `${label} · ${i + 1}/${target.parts.length}`;
        const chunk = await fetchChecked(part);
        if (offset + chunk.length > bytes.length) throw new Error('Download parts exceed their declared size');
        bytes.set(chunk, offset); offset += chunk.length;
      }
      if (offset !== bytes.length || await sha256(bytes) !== target.sha256) throw new Error('The reconstructed download failed its integrity check');
    } else bytes = await fetchChecked(target);
    relativePath(target.name); download(target.name, bytes);
  } catch (error) { showError(error); }
  finally { button.disabled = false; button.textContent = label; }
}
function persistCapture(capture) {
  const next = persistence.then(() => persistOneCapture(capture));
  persistence = next.catch(() => {});
  return next;
}
async function persistOneCapture(capture) {
  latestCapture = capture;
  $('export-diagnostics').disabled = false;
  if (capture.log) {
    const nativeLog = new TextDecoder().decode(capture.log).slice(-32768);
    $('log').textContent = [nativeLog, ...output].join('\n');
  }
  if (capture.preferences && !preferenceConflict && capture.preferences.sha256 !== preferenceHash) {
    try {
      const saved = await workspace.writeSave(preferenceNamespace, 'options.cfg', capture.preferences.bytes, { expectedSha256: preferenceHash });
      preferenceHash = saved.sha256;
    } catch (error) {
      preferenceConflict = true;
      showError(new Error('Game settings changed in another session. Download diagnostics to keep this session’s settings before closing.'));
    }
  }
  if (saveConflict) return;
  let changed = 0;
  for (const file of capture.saves) {
    const prior = sessionHashes.get(file.path) ?? null;
    if (prior === file.sha256) continue;
    try { await workspace.writeSave(sessionNamespace, file.path, file.bytes, { expectedSha256: prior }); }
    catch (error) {
      saveConflict = true;
      $('save-status').textContent = 'Save conflict — export your current saves before leaving.';
      throw new Error('Another session changed this campaign’s saved games. Your current saves remain in this session. Use “Export saved games” to keep them before closing this page.');
    }
    sessionHashes.set(file.path, file.sha256); changed++;
  }
  if (changed) $('save-status').textContent = `Saved in this browser at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}
function syncSaves() {
  if (!session || syncing || !['running', 'ready'].includes(session.state)) return;
  syncing = true;
  pendingSync = (async () => {
    try { await persistCapture(await session.capture()); }
    catch (error) { showError(error); }
    finally { syncing = false; }
  })();
  return pendingSync;
}

// A dual-build engine package carries two bundles of the same engine: the
// historical Asyncify build and a JSPI build. The JSPI bundle is selected
// only when the browser exposes the JSPI surface (WebAssembly.Suspending and
// WebAssembly.promising); every other browser keeps the Asyncify fallback.
// No user-agent sniffing. The selection rewrites the entry's factory/wasm
// references and the identity digests together, before prepareRuntime and
// the session factory checks consume them, so every downstream digest check
// runs against the bundle actually launched and the session receipt names
// it. Packages without a bundle list are left exactly as they were.
function selectEngineBundle(engine) {
  if (!Array.isArray(engine.bundles) || !Array.isArray(engine.identity?.bundles)) return;
  const jspi = typeof WebAssembly !== 'undefined' &&
    typeof WebAssembly.Suspending === 'function' && typeof WebAssembly.promising === 'function';
  const wanted = jspi ? 'jspi' : 'asyncify';
  const reference = engine.bundles.find(bundle => bundle.id === wanted);
  const identity = engine.identity.bundles.find(bundle => bundle.id === wanted);
  if (!reference || !identity) return;
  engine.factory = reference.factory; engine.wasm = reference.wasm;
  engine.identity.factorySha256 = identity.factorySha256;
  engine.identity.wasmSha256 = identity.wasmSha256;
  engine.identity.bundle = wanted;
}

async function prepare(engineId, requestedMode, { resumeSelection = null, local = null } = {}) {
  if (isBusy() || !launchReady || launchIntent && launchIntent.mode !== requestedMode) return;
  clearError(); preparing = true; mode = requestedMode; controls(); feedback.begin();
  try {
    // Refuse an obsolete build before acquiring engine data or discarding
    // the previous session's evidence. This snapshot is verified again by
    // prepareRuntime before any new runtime can be created.
    const snapshot = local ? local.snapshot : await workspace.snapshot();
    await requireLaunchBinding(launchIntent, snapshot, mode);
    if (!local) await requireLaunchBinding(launchIntent, sourceManifest, mode);
    requireCurrentBuild(snapshot, local ? local.build : build);
    selectedSaveId = campaign();
    if (localContext !== !!local) await selectLibrary(!!local);
    const storage = campaignStorage(campaignSaveRoot(), selectedSaveId, engineId, !!local);
    sessionNamespace = storage.namespace;
    $('session-end').hidden = true; $('empty-stage').hidden = false; sessionStarted = false;
    const graphicsAvailable = probeWebGL(document);
    const lockedProfile = await startedProfileForCampaign(selectedSaveId);
    if (lockedProfile && lockedProfile.id !== selectedProfile()) {
      $('strategic-profile').value = lockedProfile.id;
      showStrategicProfile();
      throw new Error(`This campaign already has a saved game with “${lockedProfile.name}”. Continue it under that profile or start a new campaign name.`);
    }
    saveConflict = false; latestCapture = null;
    output.length = 0; $('log').textContent = ''; toasts.clear(); $('runtime-details').open = false;
    preferenceNamespace = `${storage.preferences}.${selectedProfile()}`; preferenceConflict = false;
    const preferencesFile = await workspace.readSave(preferenceNamespace, 'options.cfg');
    preferenceHash = preferencesFile?.sha256 ?? null;
    $('save-status').textContent = ''; $('start-runtime').hidden = true;
    $('runtime-title').textContent = engineId === 'stock' ? 'OXCE · play' : mode === 'validate' ? 'ModLab · validate' : 'ModLab · play & inspect';
    status(graphicsAvailable ? 'Loading the engine and verifying this project’s build…' : 'WebGL is unavailable. Trying the browser rendering fallback…');
    const entry = release.engines.find(item => item.id === engineId);
    const engineBase = new URL('./', localURL(entry.manifest.url));
    const engine = await checkedJSON(entry.manifest);
    selectEngineBundle(engine);
    const saves = await selectedSaves(sessionNamespace);
    sessionHashes = new Map(saves.map(file => [file.path, file.sha256]));
    feedback.phase('Loading and checking game resources…');
    let staged = gameFiles, receipt = pipelineReceipt;
    if (local) { staged = local.stagedFiles; receipt = local.pipelineReceipt; }
    else if (!staged) {
      feedback.phase('Loading the selected game build…');
      const contentBase = new URL('./', localURL(release.gameBuild.url));
      receipt = pipelineReceipt = await fetchChecked(build.pipelineReceipt, contentBase);
      staged = gameFiles = await hydrate(build.files, contentBase, (complete, total) =>
        feedback.phase('Loading game build · ' + complete + '/' + total, complete, total), 'game-build');
    }
    const resources = await hydrate(engine.resources, engineBase, (complete, total) =>
      feedback.phase('Loading and checking game resources · ' + complete + '/' + total, complete, total), 'engine-resources');
    feedback.phase('Verifying the project and preparing the engine…');
    activePrepared = await prepareRuntime({ snapshot, build: local ? local.build : build, pipelineReceipt: receipt, stagedFiles: staged,
      engine: engine.identity, engineFiles: resources, saveFiles: saves, saveId: selectedSaveId,
      preferencesFile, runId: crypto.randomUUID(), mode, allowDiagnostic: $('allow-diagnostic').checked, resumeSelection,
      profileId: selectedProfile() });
    feedback.phase('Downloading and checking the engine…');
    const [factoryBytes, wasmBinary] = await Promise.all([
      fetchChecked(engine.factory, engineBase), fetchChecked(engine.wasm, engineBase)]);
    const factory = await loadEngineFactory({ bytes: factoryBytes, expectedSha256: engine.identity.factorySha256 });
    session = await createRuntimeSession({ factory, prepared: activePrepared, canvas: $('canvas'), wasmBinary,
      locateFile: name => localURL(name, engineBase).href, onOutput: appendOutput,
      onState: state => {
        if (state === 'exited' || state === 'failed') {
          finalizing = true; touchText.setAvailable(false); $('touch-hint').hidden = true;
          if (sessionStarted) showSessionEnd({ kind: 'pending', title: 'Finishing session…', detail: 'Capturing saved games and diagnostics.' }, true);
        }
        if (state === 'ready') status('Ready. Start when you want to enable game audio and input.');
        if (state === 'running') status(mode === 'validate' ? 'The engine is validating this project…' : 'Game running. Use the game’s Save menu or F5 to save your progress.');
        controls();
      } });
    $('session-detail').textContent = `${engine.identity.variant} ${engine.identity.version} · ${snapshot.commit.slice(0, 12)} · campaign ${selectedSaveId}`;
    $('start-runtime').textContent = mode === 'validate' ? 'Run validation' : 'Start game & audio';
    $('start-runtime').hidden = false;
    feedback.ready(mode === 'validate' ? 'Ready to run validation.' : 'Game ready. Tap Start game & audio to continue.');
    session.finished.then(async result => {
      clearInterval(saveTimer); $('start-runtime').hidden = true;
      let persistenceFailed = false;
      try { await pendingSync; if (result.saves) await persistCapture(result); }
      catch (error) { persistenceFailed = true; showError(error); }
      if (result.error || result.exitCode !== 0 || result.traceError) {
        showError(result.error || result.traceError || `The engine exited with status ${result.exitCode}.`);
      }
      const presentation = describeSessionEnd({ mode, result, persistenceFailed, saveConflict, preferenceConflict });
      status(presentation.status); await refreshSavedGames(); finalizing = false; controls();
      showSessionEnd(presentation); sessionStarted = false;
    }).catch(showError);
  } catch (error) {
    finalizing = false; feedback.fail();
    status(error?.code === 'STALE_BUILD' ? 'Rebuild required. No new game session was started.' : 'The project could not be started.');
    showError(error);
  }
  finally { preparing = false; controls(); }
}

$('prepare-stock').addEventListener('click', () => prepare('stock', 'play'));
$('prepare-debug').addEventListener('click', () => prepare('modlab', 'debug'));
$('prepare-validate').addEventListener('click', () => prepare('modlab', 'validate'));
async function prepareLocal(engineId, requestedMode) {
  if (!localBuild || isBusy()) return;
  if (launchIntent) { showError(new Error('Local builds are not available in a bound Studio launch.')); return; }
  await prepare(engineId, requestedMode, { local: localBuild });
}
$('prepare-local-stock').addEventListener('click', () => prepareLocal('stock', 'play'));
$('prepare-local-debug').addEventListener('click', () => prepareLocal('modlab', 'debug'));
$('prepare-local-validate').addEventListener('click', () => prepareLocal('modlab', 'validate'));
function localGatePasses() {
  return !!localBuild && localBuild.build.pipeline.exitCode === 0 &&
    localBuild.build.pipeline.missionSourceGate === 'PASS_RUNTIME_UNVERIFIED';
}
async function loadLocalBundle(read) {
  if (!launchReady || launchIntent || isBusy()) return;
  clearError();
  try {
    await bundleLoader.load(async () => {
      controls();
      $('local-build-status').textContent = 'Opening the bundle…';
      const bytes = await read();
      $('local-build-status').textContent = 'Verifying the bundle…';
      return bytes;
    }, async loaded => {
      localBuild = loaded;
      const identity = loaded.build.projectId + ' · ' + loaded.build.contentTreeSha256.slice(0, 12);
      $('local-build-project').textContent = identity;
      $('save-source').options[1].textContent = 'Local build · ' + identity;
      $('local-actions').hidden = false;
      $('allow-diagnostic').checked = false;
      $('diagnostic-notice').hidden = build.pipeline.exitCode === 0 &&
        build.pipeline.missionSourceGate === 'PASS_RUNTIME_UNVERIFIED' && localGatePasses();
      $('local-build-status').textContent = `Verified ${identity} · revision ${loaded.snapshot.commit.slice(0, 12)} · ${loaded.stagedFiles.length} game files.` +
        (localGatePasses() ? ' Choose Play local build to start.' : ' Review the development build notice above before continuing.');
      status('Local build loaded. Play at the top still starts the release.');
      await selectLibrary(true);
    });
  } catch (error) {
    $('local-build-status').textContent = 'Bundle not loaded. ' + error.message +
      (localBuild ? ' Still available: ' + $('local-build-project').textContent + '.' : ' Choose a build bundle ZIP to try again.');
  } finally { controls(); }
}
$('local-build-file').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = '';
  if (file) await loadLocalBundle(async () => {
    if (file.size > LIMITS.bytes + 8 * 1024 * 1024) throw new Error('ZIP exceeds the 40 MiB input limit.');
    return new Uint8Array(await file.arrayBuffer());
  });
});
$('local-build-load-url').addEventListener('click', async () => {
  const value = $('local-build-url').value.trim();
  if (!value) { $('local-build-status').textContent = 'Enter a public HTTPS bundle URL.'; $('local-build-url').focus(); return; }
  await loadLocalBundle(() => fetchLocalBundle(value));
});
$('allow-diagnostic').addEventListener('change', controls);
$('start-runtime').addEventListener('click', () => {
  try {
    $('start-runtime').hidden = true; feedback.dismiss(); $('empty-stage').hidden = true; $('session-end').hidden = true;
    sessionStarted = true; document.body.dataset.gameActive = String(mode !== 'validate');
    $('game-stage').hidden = mode === 'validate'; gameViewport.refresh();
    $('fullscreen').hidden = mode === 'validate';
    touchText.setAvailable(mode !== 'validate');
    $('touch-hint').hidden = mode === 'validate' || !observeBrowserHost(window).host.includes('pointer.touch');
    session.start();
    if (mode !== 'validate') { $('canvas').focus(); $('game-stage').scrollIntoView({ block: 'center' }); }
    saveTimer = setInterval(syncSaves, 2000);
  } catch (error) { showError(error); }
});
document.addEventListener('fullscreenchange', () => gameViewport.refresh());
$('fullscreen').addEventListener('click', () => {
  const container = $('game-container'), request = container.requestFullscreen;
  if (typeof request !== 'function') {
    showError(new Error('Full screen is unavailable in this browser. You can continue playing in the game panel.'));
    return;
  }
  try {
    Promise.resolve(request.call(container)).catch(() => {
      showError(new Error('This browser did not allow full screen. You can continue playing in the game panel.'));
    });
  } catch {
    showError(new Error('This browser did not allow full screen. You can continue playing in the game panel.'));
  }
});
$('export-saves').addEventListener('click', () => exportSaves());
async function exportSaves(key) {
  try {
    key ??= namespace(campaign());
    const files = await savesForExport(key, sessionNamespace, session, latestCapture, selectedSaves);
    if (!files.length) throw new Error('There are no saved games in this campaign yet. Save inside the game first.');
    // Export ordinary native files individually; their contents are never rewritten.
    for (const file of files) download(file.path, file.bytes);
    $('save-status').textContent = `Exported ${files.length} native save file${files.length === 1 ? '' : 's'}.`;
  } catch (error) { showError(error); }
}
$('import-save').addEventListener('change', async event => {
  try {
    const file = event.target.files[0]; if (!file) return;
    relativePath(file.name);
    if (file.name.includes('/') || !/\.(?:a?sav)$/.test(file.name) || file.size > 128 * 1024 * 1024) throw new Error('Select a native .sav or .asav file.');
    await workspace.writeSave(namespace(campaign()), file.name, new Uint8Array(await file.arrayBuffer()), { expectedSha256: null });
    $('save-status').textContent = 'Save imported. Choose it in Saved games or open it from the game’s Load menu.';
    await refreshSavedGames();
  } catch (error) { showError(error.code === 'SOURCE_CONFLICT' ? new Error('A save with that name already exists. Choose a new campaign to import it without overwriting your existing save.') : error); }
  finally { event.target.value = ''; }
});
$('export-diagnostics').addEventListener('click', async () => {
  try {
    const capture = session && ['ready', 'running'].includes(session.state) ? await session.capture() : latestCapture;
    if (!capture) throw new Error('No run has produced diagnostics yet.');
    const report = { ...capture, saves: capture.saves.map(({ path, sha256 }) => ({ path, sha256 })),
      preferences: capture.preferences ? { sha256: capture.preferences.sha256, nativeOptions: decoder.decode(capture.preferences.bytes) } : null,
      log: capture.log ? decoder.decode(capture.log) : null, trace: capture.trace ? decoder.decode(capture.trace) : null };
    download(`oxce-${capture.receipt.runId}.json`, JSON.stringify(report, null, 2), 'application/json');
  } catch (error) { showError(error); }
});
window.addEventListener('beforeunload', event => {
  if (session?.state === 'running' || saveConflict) { event.preventDefault(); event.returnValue = ''; }
});

async function offlineSetup() {
  const serviceWorker = navigator.serviceWorker;
  $('offline-state').textContent = navigator.onLine ? 'Online' : 'Offline';
  if (!serviceWorker) return;
  let registration, progress, failure = false;
  const watched = new WeakSet();
  const show = () => {
    $('offline-state').textContent = offlineStatus({
      controlled: !!serviceWorker.controller,
      active: registration?.active?.state === 'activated',
      waiting: !!registration?.waiting,
      progress, failure,
    }).replace('Offline ready', 'App shell ready · game files on demand');
    $('offline-pack').disabled = !serviceWorker.controller || !release?.engines?.length;
  };
  const watch = worker => {
    if (!worker || watched.has(worker)) return;
    watched.add(worker);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !serviceWorker.controller) failure = true;
      show();
    });
  };
  // Install progress is advisory, never the final authority for a controlled page.
  // A queued last-progress event may arrive after controllerchange.
  serviceWorker.addEventListener('controllerchange', show);
  serviceWorker.addEventListener('message', event => {
    if (event.source?.scriptURL !== new URL('./sw.js', base).href) return;
    if (event.data?.type === 'pack-progress') {
      $('pack-status').textContent = 'Saving selected offline files · ' + event.data.complete + '/' + event.data.total;
    } else if (event.data?.type === 'pack-ready') {
      $('pack-status').textContent = 'Selected game and project saved for offline use.';
      $('offline-pack').disabled = false;
    } else if (event.data?.type === 'pack-failed') {
      $('pack-status').textContent = 'Offline download failed. Reconnect and retry.';
      $('offline-pack').disabled = false;
    } else if (event.data?.type === 'offline-progress') {
      progress = { complete: event.data.complete, total: event.data.total };
      show();
    } else if (event.data?.type === 'offline-failed') {
      failure = true;
      show();
      console.error(event.data.error);
    } else if (event.data?.type === 'offline-ready') show();
  });
  try {
    registration = await serviceWorker.register('./sw.js');
    watch(registration.installing);
    watch(registration.active);
    watch(registration.waiting);
    registration.addEventListener('updatefound', () => {
      progress = undefined; failure = false;
      watch(registration.installing); show();
    });
    serviceWorker.ready.then(() => { watch(registration.active); show(); }).catch(console.error);
    window.addEventListener('online', show);
    window.addEventListener('offline', show);
    show();
  } catch {
    $('offline-state').textContent = 'Online · offline setup unavailable';
  }
}

try {
  launchIntent = readLaunchIntent(location.hash);
  const response = await fetch('./release.json', { credentials: 'omit', redirect: 'error', cache: 'no-cache' });
  if (!response.ok) throw releaseFileLoadError({ status: response.status, url: 'release.json' });
  release = await response.json();
  if (release.format !== 'oxce-workshop/release/v1' || !Array.isArray(release.engines)) throw new Error('Unsupported workshop release');
  sourceManifest = await checkedJSON(release.sourceSnapshot);
  // Refuse the wrong published revision before importing or adopting source.
  await requireLaunchBinding(launchIntent, sourceManifest);
  build = await checkedJSON(release.gameBuild);
  const sourceFiles = await hydrate(sourceManifest.files, new URL('./', localURL(release.sourceSnapshot.url)), () => {}, 'source-snapshot');
  project = JSON.parse(decoder.decode(sourceFiles.find(file => file.path === 'modstudio.project.json').bytes));
  populateStrategicProfiles(project);
  store = await openIndexedStore();
  const incoming = { store, projectId: project.id, repository: sourceManifest.repository,
    commit: sourceManifest.commit, files: sourceFiles, origin: 'published-project-snapshot' };
  try { workspace = await openRepository(incoming); }
  catch (error) {
    if (error.code !== 'SOURCE_CONFLICT') throw error;
    if (launchIntent) throw new Error('Stored project revision differs from this bound Studio launch. Preserve the existing working copy and open the matching project explicitly.');
    const stored = await openStoredRepository({ store, projectId: project.id });
    const prior = await stored.snapshot();
    if (prior.repository !== sourceManifest.repository || prior.dirty) {
      workspace = stored;
      showError(new Error('A newer example build is available. Your existing project has been preserved; open Studio to review and build your changes before playing.'));
    } else workspace = await adoptCleanRepositorySnapshot({ ...incoming, expectedCommit: prior.commit, expectedGeneration: prior.generation });
  }
  const openedSnapshot = await workspace.snapshot();
  await requireLaunchBinding(launchIntent, openedSnapshot);
  // Content binding alone does not establish that a build is applicable to
  // the current working-copy generation. Refuse a stale bound launch before
  // acknowledging readiness. Standalone recovery (including save export)
  // remains available; prepare() independently checks again for every run.
  if (launchIntent) requireCurrentBuild(openedSnapshot, build);
  $('local-project-files').href = './portable-project.html?project=' + encodeURIComponent(project.id);
  $('project-name').textContent = project.name;
  $('project-description').textContent = 'An original chapters I–IV development preview for the OXCE engine. Source gate passes; complete campaign not qualified. Signal Frontier: Apache-2.0 code; CC BY 4.0 creative content. Names/logos excluded; other license notices apply.';
  $('revision').textContent = (await workspace.snapshot()).commit.slice(0, 12);
  $('diagnostic-notice').hidden = build.pipeline.exitCode === 0 && build.pipeline.missionSourceGate === 'PASS_RUNTIME_UNVERIFIED';
  if (release.studio?.url) {
    const url = new URL(release.studio.url, base);
    if (url.protocol !== 'https:' && url.origin !== base.origin) throw new Error('Invalid Studio entry point');
    $('open-studio').href = url.href; $('open-studio').hidden = false; $('studio-status').hidden = true;
  }
  for (const engine of release.engines) {
    const option = document.createElement('option'); option.value = engine.id; option.textContent = engine.id === 'stock' ? 'OXCE' : 'ModLab'; $('offline-engine').append(option);
  }
  for (const target of release.nativeDownloads ?? []) {
    const button = document.createElement('button'); button.className = 'text-button'; button.textContent = target.label;
    button.addEventListener('click', () => downloadArtifact(target, button)); $('native-downloads').append(button);
  }
  for (const target of release.sourceDownloads ?? []) {
    const button = document.createElement('button'); button.className = 'text-button'; button.textContent = target.label;
    button.addEventListener('click', () => downloadArtifact(target, button)); $('source-downloads').append(button);
  }
  store.subscribe(async event => {
    if (event.table === 'saves' && event.key?.[0] === project.id && !isBusy()) { await refreshSavedGames(); return; }
    if (event.table !== 'source' || !activePrepared || localContext) return;
    const current = await workspace.snapshot();
    if (current.treeSha256 !== activePrepared.receipt.source.treeSha256) $('session-detail').textContent += ' · Source has changed. Rebuild before the next run.';
  });
  const requested = launchIntent && ({play:'stock OXCE',debug:'ModLab debug',validate:'ModLab validation'}[launchIntent.mode]);
  if (launchIntent && !release.engines.some(engine=>engine.id===(launchIntent.mode==='play'?'stock':'modlab'))) throw new Error('Requested engine is not available in this workshop release');
  const action = launchIntent && ({play:'Play',debug:'Play & inspect',validate:'Validate'}[launchIntent.mode]);
  status(requested ? 'Studio requested ' + requested + ' for this exact saved project. Choose ' + action + ' to prepare the engine.' :
    release.engines.length ? 'Choose Play, then Start game & audio when the download finishes.' : 'No engine build is included in this release.');
  finishOpen(); launchReady=true; controls(); finishLaunchCheck(true); offlineSetup(); await refreshSavedGames();
} catch (error) { finishOpen({ outcome: 'failed' }); launchReady=false; finishLaunchCheck(false); status('The workshop could not open this project.'); $('offline-state').textContent = 'Unavailable'; showError(error); controls(); }

$('export-performance').addEventListener('click', () => {
  download('oxce-host-performance.json', JSON.stringify(trace.snapshot(), null, 2), 'application/json');
});

$('offline-pack').addEventListener('click', async () => {
  const worker = navigator.serviceWorker?.controller, engine = $('offline-engine').value;
  if (!worker || !release?.engines?.some(e => e.id === engine)) return;
  $('offline-pack').disabled = true;
  $('pack-status').textContent = 'Checking selected offline files…';
  try {
    const manifest = await checkedJSON(release.cedar.manifest);
    const plan = planCedarDelivery(manifest, release.cedar.policy, observeBrowserHost(window), engine);
    $('pack-status').textContent = 'Saving ' + plan.materializedBytes.toLocaleString() + ' bytes for offline use…';
    worker.postMessage({ type: 'save-offline-pack', engine, urls: plan.artifacts.map(a => a.url) });
  } catch (error) {
    $('pack-status').textContent = 'Offline plan unavailable: ' + error.message;
    $('offline-pack').disabled = false;
  }
});

