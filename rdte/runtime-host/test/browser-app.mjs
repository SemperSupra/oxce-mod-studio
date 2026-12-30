/* Actual compiled OXCE in the assembled PWA. No replacement game or filesystem. */
import { chromium, expect } from 'playwright/test';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { parseAllDocuments, parse } from 'yaml';
import { installAudioCapture, saveCapturedAudio } from './audio-capture.mjs';

const root = resolve(process.env.PWA_DIRECTORY ?? ''), evidence = resolve(process.env.EVIDENCE_DIR ?? '');
if (!process.env.PWA_DIRECTORY || !process.env.EVIDENCE_DIR) throw new Error('PWA_DIRECTORY and EVIDENCE_DIR are required');
await mkdir(evidence, { recursive: true });
// The packaged release record is the qualification oracle for this replay:
// non-diagnostic chapters I-IV preview, complete game not qualified.
const releaseRecord = JSON.parse(await readFile(resolve(root, 'release.json'), 'utf8'));
assert.equal(releaseRecord.qualification.sourceGate, 'PASS_RUNTIME_UNVERIFIED');
assert.equal(releaseRecord.qualification.completeGame, 'NOT_QUALIFIED');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
// This static server is part of the public Linux CI qualification, not a local
// replacement for Sites preview. It serves measured files without HTML rewrites.
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const name = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
    const path = resolve(root, name);
    if (!path.startsWith(root + sep) || !(await stat(path)).isFile()) throw new Error('not a file');
    const bytes = await readFile(path);
    res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(bytes);
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
const errors = [], observations = { engine: 'ACTUAL_COMPILED_OXCE', completeGame: 'NOT_QUALIFIED', sourceGate: releaseRecord.qualification.sourceGate, humanListening: 'NOT_RUN' };
let page;
function campaign(bytes) {
  const documents = parseAllDocuments(bytes.toString());
  for (const doc of documents) assert.equal(doc.errors.length, 0);
  const games = documents.map(doc => doc.toJSON()).filter(x => x && Array.isArray(x.bases));
  assert.equal(games.length, 1); return games[0];
}
async function clickNative(x, y, settleMs = 1000) {
  const box = await page.locator('#canvas').boundingBox();
  assert.ok(box && box.width && box.height);
  await page.mouse.click(box.x + x * box.width / 640, box.y + y * box.height / 400);
  await page.waitForTimeout(settleMs); // native Asyncify SDL frame, not DOM text
}
async function screenshot(name) { await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true }); }
async function prepare(engine = 'stock') {
  // No diagnostic opt-in: the notice must be hidden and the box unchecked.
  await expect(page.locator('#diagnostic-notice')).toBeHidden();
  assert.equal(await page.locator('#allow-diagnostic').isChecked(), false);
  await page.locator(engine === 'stock' ? '#prepare-stock' : '#prepare-debug').click();
  await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });
  await page.locator('#start-runtime').click();
  await expect(page.locator('#log')).toContainText('OpenXcom started successfully!', { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (engine === 'stock' && !observations.viewportFit) {
    const original = page.viewportSize();
    const measurements = [];
    // Rotate the rendered browser viewport, not the native framebuffer.
    for (const viewport of [{ width:390, height:844 }, { width:844, height:390 }, { width:320, height:240 }, original]) {
      await page.setViewportSize(viewport);
      await expect.poll(async () => page.locator('#canvas').evaluate(canvas => {
        const rect = canvas.getBoundingClientRect();
        return Math.abs(rect.width / rect.height - canvas.width / canvas.height);
      })).toBeLessThan(0.03);
      const measured = await page.locator('#canvas').evaluate(canvas => ({
        width: canvas.width, height: canvas.height, renderedWidth: canvas.getBoundingClientRect().width,
        renderedHeight: canvas.getBoundingClientRect().height, viewportWidth: innerWidth
      }));
      assert.ok(measured.renderedWidth <= viewport.width + 1);
      assert.ok(measured.renderedHeight <= viewport.height + 1);
      measurements.push({ viewport, ...measured });
      await expect(page.locator('#game-stage')).toBeVisible();
      await expect(page.locator('#session-end')).toBeHidden();
    }
    observations.viewportFit = measurements;
    await page.setViewportSize({ width:390, height:844 });
    await expect.poll(() => page.locator('#game-stage').evaluate(stage => getComputedStyle(stage).getPropertyValue('--game-visible-height').trim())).toBe('844px');
    await page.locator('#game-stage').evaluate(stage => stage.style.setProperty('--game-visible-height', '180px'));
    const keyboardFit = await page.locator('#canvas').evaluate(canvas => ({
      width: canvas.getBoundingClientRect().width, height: canvas.getBoundingClientRect().height,
      aspect: canvas.getBoundingClientRect().width / canvas.getBoundingClientRect().height,
      intrinsicAspect: canvas.width / canvas.height
    }));
    assert.ok(keyboardFit.height <= 180, 'game canvas should fit above an on-screen keyboard');
    assert.ok(Math.abs(keyboardFit.aspect - keyboardFit.intrinsicAspect) < 0.03);
    observations.keyboardViewport = keyboardFit;
    await page.locator('#game-stage').evaluate(stage => stage.style.removeProperty('--game-visible-height'));
  }
}
async function exportedSave(name) {
  const libraryTools = page.locator('#library-tools');
  if (!await libraryTools.evaluate(element => element.open)) {
    await page.locator('#library-tools > summary').click();
  }
  await expect(libraryTools).toHaveAttribute('open', '');
  await expect(page.locator('#export-saves')).toBeVisible();
  await expect(page.locator('#export-saves')).toBeEnabled();
  const downloadWait = page.waitForEvent('download');
  await page.locator('#export-saves').click();
  const download = await downloadWait;
  assert.equal(download.suggestedFilename(), '_quick_.asav');
  const path = `${evidence}/${name}.asav`; await download.saveAs(path);
  const bytes = await readFile(path); return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), game: campaign(bytes) };
}
async function openSavedGames() {
  const libraryTools = page.locator('#library-tools');
  if (!await libraryTools.evaluate(element => element.open)) await page.locator('#library-tools > summary').click();
  await expect(libraryTools).toHaveAttribute('open', '');
}
async function selectSavedCampaign(id) {
  await openSavedGames();
  await page.locator('#saved-campaign').selectOption(id);
}
async function selectSavedSlot(id) {
  await openSavedGames();
  await page.locator('#saved-slot').selectOption(id);
}
async function diagnostics(name) {
  await page.locator('.diagnostics').evaluate(element => { element.open = true; });
  const wait = page.waitForEvent('download'); await page.locator('#export-diagnostics').click();
  const download = await wait, path = `${evidence}/${name}.json`; await download.saveAs(path);
  return JSON.parse(await readFile(path, 'utf8'));
}
async function quitCampaign(evidencePrefix = null) {
  await page.locator('#canvas').focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(2000);
  if (evidencePrefix) await screenshot(`${evidencePrefix}-pause`);
  await clickNative(256, 210, 2500);
  if (evidencePrefix) await screenshot(`${evidencePrefix}-abandon-confirmation`);
  await clickNative(126, 300, 2500);
  if (evidencePrefix) await screenshot(`${evidencePrefix}-main-menu`);
  await clickNative(420, 312, 2500);
  await expect(page.locator('#status')).toContainText('Session ended.', { timeout: 20000 });
  await expect(page.locator('#session-end')).toBeVisible();
  await expect(page.locator('#session-end-title')).toHaveText('Game session ended');
  await expect(page.locator('#game-stage')).toBeHidden();
  await expect(page.locator('#return-to-workshop')).toBeEnabled();
}
try {
  page = await context.newPage(); page.on('pageerror', error => errors.push(String(error)));
  await installAudioCapture(page);
  await page.goto(url); await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();
  const libraryTools = page.locator('#library-tools');
  await expect(libraryTools).not.toHaveAttribute('open', '');
  await page.locator('#library-tools > summary').click();
  await expect(libraryTools).toHaveAttribute('open', '');
  // The profile chooser teaches the opening trade space progressively: a
  // one-line summary is visible first, with concrete effects behind disclosure.
  let profile = page.locator('#strategic-profile'); const profileDetails = page.locator('#profile-details');
  await expect(profile).toBeVisible(); await expect(profile).toBeEnabled();
  await expect(profile).toHaveValue('baseline');
  await expect(profileDetails).not.toHaveAttribute('open');
  await expect(page.locator('#profile-summary')).toContainText('current balanced opening');
  await screenshot('00-profile-collapsed');
  await profile.selectOption('research-subsurface');
  await expect(page.locator('#profile-summary')).toContainText('analysis and sample work');
  await profileDetails.locator('summary').click();
  await expect(profileDetails).toHaveAttribute('open', '');
  await expect(page.locator('#profile-starting-assets')).toContainText('Two surveyors');
  await expect(page.locator('#profile-follow-on')).toContainText('subsurface methods review');
  await expect(page.locator('#profile-tradeoff')).toContainText('Two fewer opening field specialists');
  await screenshot('00-profile-expanded');
  const profileDisclosureRows = [];
  const expectedProfileSummaries = {
    baseline: 'The current balanced opening at the Aster outpost.',
    'aggressive-above-ground': 'Put the larger field team on an exposed, higher-tempo response plan.',
    'research-subsurface': 'Move capacity from field response into analysis and sample work.',
    seabased: 'Keep a balanced crew at the common base and reserve extra capacity for mobile survey work.',
    undersea: 'Favor quiet analysis and a smaller sample team over immediate field response.',
    orbital: 'Prioritize wide-area sensing and remote analysis from the same supported base site.'
  };
  for (const id of ['baseline', 'aggressive-above-ground', 'research-subsurface', 'seabased', 'undersea', 'orbital']) {
    await profile.selectOption(id);
    await expect(page.locator('#profile-summary')).toHaveText(expectedProfileSummaries[id]);
    const row = {
      id,
      summary: (await page.locator('#profile-summary').textContent()).trim(),
      startingAssets: (await page.locator('#profile-starting-assets').textContent()).trim(),
      followOn: (await page.locator('#profile-follow-on').textContent()).trim(),
      tradeoff: (await page.locator('#profile-tradeoff').textContent()).trim()
    };
    for (const field of ['summary', 'startingAssets', 'followOn', 'tradeoff']) assert.ok(row[field], `${id} must disclose ${field}`);
    profileDisclosureRows.push(row);
  }
  await profile.selectOption('baseline');
  await profileDetails.locator('summary').click();
  await expect(profileDetails).not.toHaveAttribute('open');
  observations.strategicProfileDisclosure = { baselineDefault: true, oneLineSummary: true,
    expandedStartFollowOnTradeoff: true, allSixProfilesDisclosed: true, rows: profileDisclosureRows,
    returnedToBaseline: true };
  // Workshop UI measurements, distinct from native game qualification.
  const targets = {};
  for (const [label, viewport] of [
    ['desktop', { width: 1440, height: 1100 }],
    ['phone', { width: 390, height: 844 }],
    ['tablet', { width: 820, height: 1180 }]
  ]) {
    await page.setViewportSize(viewport);
    targets[label] = {};
    for (const id of ['#prepare-stock', '#prepare-validate']) {
      const box = await page.locator(id).boundingBox();
      assert.ok(box && box.height >= 44, `${label} ${id} must be at least 44 CSS px tall`);
      targets[label][id] = box.height;
    }
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  // A synthetic loading indicator uses the exact workshop CSS without racing the
  // real engine's loading transition. The existing native replay follows.
  const motion = await page.evaluate(() => {
    const indicator = document.createElement('section');
    indicator.className = 'load-feedback'; indicator.dataset.state = 'loading';
    const phase = document.createElement('p'); phase.id = 'load-phase';
    const existing = document.getElementById('load-phase');
    existing.id = 'load-phase-original';
    indicator.append(phase); document.body.append(indicator);
    try {
      const style = getComputedStyle(phase, '::before');
      return { animationName: style.animationName, duration: parseFloat(style.animationDuration) };
    } finally { indicator.remove(); existing.id = 'load-phase'; }
  });
  assert.equal(motion.animationName, 'none', 'Reduced-motion loading indicator must not pulse');
  assert.ok(motion.duration <= 0.001, 'Reduced-motion duration must be effectively zero');
  observations.workshopUI = { targets, reducedMotion: motion };
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await screenshot('01-project');
  await page.evaluate(() => { __pcm.enabled = true; });
  await prepare(); await screenshot('02-main-menu');
  await clickNative(220, 200); await clickNative(320, 82); await clickNative(238, 344);
  await clickNative(320, 205);
  await page.locator('#text-keyboard-toggle').click();
  await page.locator('#game-text').fill('Web Base');
  await page.getByRole('button', { name: 'Send and Enter' }).click();
  await expect(page.locator('#text-keyboard')).toBeHidden();
  await page.locator('#canvas').focus();
  await page.waitForTimeout(1500); await page.keyboard.press('F5');
  await expect(page.locator('#save-status')).toContainText('Saved in this browser', { timeout: 15000 });
  const first = await exportedSave('03-native-browser-save');
  assert.equal(first.game.bases.length, 1); const base = first.game.bases[0];
  assert.equal(base.name, 'Web Base'); assert.equal(base.facilities.length, 5); assert.equal(base.soldiers.length, 4);
  assert.equal(base.scientists, 4); assert.equal(base.crafts.length, 1);
  observations.nativeCampaign = { sha256: first.sha256, base: base.name, facilities: 5, soldiers: 4, scientists: 4, craft: 1, funds: first.game.funds };
  observations.audio = await saveCapturedAudio(page, `${evidence}/04-native-audio.wav`);
  assert.equal(observations.audio.recording, 'NATIVE_ENGINE_OUTPUT'); assert.ok(observations.audio.nonzero);
  const initial = await diagnostics('04-native-preferences-before');
  const initialSoundVolume = parse(initial.preferences.nativeOptions).options.soundVolume;
  assert.equal(initial.receipt.preferences.origin, 'defaults');
  await page.locator('#canvas').focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await screenshot('05-pause'); await clickNative(256, 262); await clickNative(96, 72);
  await screenshot('06-audio-before');
  // The source-backed native slider clamps at its left endpoint.
  await clickNative(200, 116); await screenshot('07-audio-after'); await clickNative(116, 368);
  await page.waitForTimeout(2500); const beforeQuit = await diagnostics('08-run-before-quit');
  // The endpoint avoids CSS/native integer quantization of an interior click.
  // Preserve precisely the value written by the actual game.
  const selectedSoundVolume = parse(beforeQuit.preferences.nativeOptions).options.soundVolume;
  assert.equal(selectedSoundVolume, 0);
  observations.nativePreferences = { initialStoredSoundVolume: initialSoundVolume ?? null, selectedSoundVolume };
  assert.equal(beforeQuit.receipt.preferences.origin, 'defaults');
  await quitCampaign(); const ended = await diagnostics('09-normal-exit');
  assert.equal(ended.exitCode, 0); assert.equal(ended.error, null);
  assert.doesNotMatch(ended.log, /\[(?:ERROR|FATAL|WARN|WARNING)\]/);
  await expect(page.locator('#offline-state')).toHaveText('Offline ready', { timeout: 90000 });
  observations.offlineCacheReady = true;
  await page.close(); await context.setOffline(true);
  page = await context.newPage(); page.on('pageerror', error => errors.push(String(error)));
  await page.goto(url); await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();
  profile = page.locator('#strategic-profile');
  assert.ok(first.game.geoscapeEvents.some(event => event.name === 'STR_SF_CAIRN_DAWN'),
    'the saved campaign includes its opening relay briefing');
  await prepare(); await clickNative(220, 256); await screenshot('10-offline-load-list'); await clickNative(200, 92);
  await page.waitForTimeout(2500); // allow the native Load Game screen to restore the saved briefing
  await screenshot('10a-offline-restored-geoscape');
  await page.locator('#canvas').focus(); await page.keyboard.press('F5');
  await expect(page.locator('#save-status')).toContainText('Saved in this browser', { timeout: 20000 });
  const restored = await exportedSave('11-offline-restored-save');
  assert.deepEqual(restored.game.bases, first.game.bases); assert.deepEqual(restored.game.funds, first.game.funds);
  const offline = await diagnostics('12-offline-restored-run');
  assert.equal(offline.receipt.preferences.origin, 'stored-native-options');
  assert.equal(parse(offline.preferences.nativeOptions).options.soundVolume, selectedSoundVolume);
  observations.offlineReload = { actualGame: true, exactBasesAndFunds: true, nativeSaveSHA256: restored.sha256, soundVolume: selectedSoundVolume };
  await screenshot('13-offline-geoscape'); await quitCampaign();
  // The host recovery list must survive a new page and allow explicit recovery
  // without manually navigating the native Load Game menu.
  await page.locator('#session-end-saves').click();
  await expect(page.locator('#saved-slot')).toHaveValue('_quick_.asav');
  await expect(page.locator('#saved-campaign')).toHaveValue('campaign-1');
  await page.locator('#resume-copy').click();
  await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });
  await expect(page.locator('#save-id')).toHaveValue(/^resume-/);
  const continuationId = await page.locator('#save-id').inputValue();
  await page.locator('#start-runtime').click();
  await expect(page.locator('#log')).toContainText('OpenXcom started successfully!', { timeout: 60000 });
  // -continue enters the native LoadGameState; wait for its startup log and
  // allow its asynchronous load to settle before sending exactly one F5.
  // Never send input from a polling assertion: an extra quick-save can drain
  // the SDL event queue and consume the subsequent Escape (SaveGameState::think).
  await expect(page.locator('#log')).toContainText('Loading last saved game', { timeout: 60000 });
  await page.waitForTimeout(2500); // same native-settle interval as the offline replay
  await expect(page.locator('#save-status')).toHaveText('');
  await screenshot('13a-host-resumed-geoscape');
  await page.locator('#canvas').focus(); await page.keyboard.press('F5');
  await expect(page.locator('#save-status')).toContainText('Saved in this browser', { timeout: 20000 });
  const recovered = await exportedSave('13b-host-resumed-save');
  assert.notEqual(recovered.sha256, restored.sha256, 'the resumed engine must create a fresh native save, not merely export the copied bytes');
  assert.deepEqual(recovered.game.bases, restored.game.bases);
  assert.deepEqual(recovered.game.funds, restored.game.funds);
  const recovery = await diagnostics('13c-host-resume-receipt');
  assert.equal(recovery.receipt.saveId, continuationId);
  assert.deepEqual(recovery.receipt.resumeSelection, { path: '_quick_.asav', sha256: restored.sha256 });
  await quitCampaign('13d-host-resume-quit');
  const resumedEnd = await diagnostics('13e-host-resume-normal-exit');
  assert.equal(resumedEnd.exitCode, 0); assert.equal(resumedEnd.error, null);
  assert.equal(resumedEnd.receipt.saveId, continuationId);
  await selectSavedCampaign('campaign-1');
  await expect(page.locator('#save-id')).toHaveValue('campaign-1');
  await expect(page.locator('#saved-slot')).toHaveValue('_quick_.asav');
  const original = await exportedSave('13d-original-preserved');
  assert.equal(original.sha256, restored.sha256);
  observations.hostResume = { explicitSelection: true, exactBasesAndFunds: true, originalPreserved: true,
    resumeSelection: recovery.receipt.resumeSelection, continuationId };


  // Additional isolated actual-browser qualification lane. Two distinguishable
  // slots use native F5 bytes, not rewritten YAML or invented game state.
  // The earlier one comes from the already-tested native first save; the newer
  // one comes from a second native campaign in this disposable context.
  const fixtureId = 'multi-slot-fixture';
  const olderSlot = 'older-native.asav', quickSlot = '_quick_.asav';
  const fixtureCampaign = async (id) => {
    await page.locator('#save-id').fill(id);
    await page.locator('#save-id').dispatchEvent('change');
  };
  const savedRows = async (id, includeBytes = '') => page.evaluate(async ({ id, includeBytes }) => {
    // Use the actual pinned adapter; additionally hash the actual read bytes.
    const { openIndexedStore } = await import('./workspace/indexeddb.mjs');
    const store = await openIndexedStore();
    try {
      const rows = (await store.listSaves(['signal-frontier'])).filter(({ key }) =>
        key.length === 3 && key[0] === 'signal-frontier' &&
        key[1].endsWith('.' + id) && /\.(?:a?sav)$/.test(key[2]));
      const hashes = await Promise.all(rows.map(async ({ key, value }) => ({
        key, name: key[2], sha256: value.sha256, version: value.version,
        bytesDigest: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', value.bytes)),
          byte => byte.toString(16).padStart(2, '0')).join(''),
        ...(includeBytes === key[2] ? { bytes: Array.from(value.bytes) } : {})
      })));
      return hashes.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    } finally { store.close(); }
  }, { id, includeBytes });
  const projectNativeKeys = async () => page.evaluate(async () => {
    const { openIndexedStore } = await import('./workspace/indexeddb.mjs');
    const store = await openIndexedStore();
    try {
      return (await store.listSaves(['signal-frontier'])).map(({ key }) => key)
        .filter(key => key.length === 3 && /\.(?:a?sav)$/.test(key[2]))
        .map(key => JSON.stringify(key)).sort();
    } finally { store.close(); }
  });
  const verifyRows = rows => {
    assert.ok(rows.every(row => row.sha256 === row.bytesDigest), 'Persisted slot bytes differ from metadata');
    assert.equal(new Set(rows.map(row => row.key[1])).size, 1);
  };
  // No raw DB manipulation of ordinary campaign state. This test seam is
  // restricted to one fictional slot; it intentionally omits BroadcastChannel
  // notification so the stale-list race is deterministic rather than timed.
  const replaceFixtureSlot = async (key, oldDigest, replacement, declaredDigest) => {
    assert.equal(key[0], 'signal-frontier'); assert.ok(key[1].endsWith('.' + fixtureId));
    assert.equal(key[2], olderSlot);
    await page.evaluate(async ({ key, oldDigest, replacement, declaredDigest }) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('oxce-studio-working-copies-v1', 1);
        req.onupgradeneeded = () => req.transaction.abort();
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
      });
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction('saves', 'readwrite'), store = tx.objectStore('saves');
          const get = store.get(key); let refusal;
          get.onsuccess = () => {
            try {
              if (!get.result || get.result.sha256 !== oldDigest || !Number.isSafeInteger(get.result.version))
                throw new Error('Unexpected fictional slot precondition');
              store.put({ ...get.result, bytes: new Uint8Array(replacement), sha256: declaredDigest,
                version: get.result.version + 1 }, key);
            } catch (error) { refusal = error; tx.abort(); }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(refusal ?? tx.error);
          tx.onabort = () => reject(refusal ?? tx.error ?? new Error('Fixture transaction aborted'));
        });
      } finally { db.close(); }
    }, { key, oldDigest, replacement: Array.from(replacement), declaredDigest });
  };
  // Avoid adding raw save or diagnostics files to evidence for this lane.
  const inMemoryDiagnostics = async () => {
    await page.locator('.diagnostics').evaluate(element => { element.open = true; });
    const waiting = page.waitForEvent('download');
    await page.locator('#export-diagnostics').click();
    const received = await waiting;
    try { return JSON.parse(await readFile(await received.path(), 'utf8')); }
    finally { await received.delete(); }
  };
  const nativeF5 = async (id, { continuing = false, expectedPriorSHA256 = null } = {}) => {
    // No repeated input: the actual native save routine drains the SDL queue.
    // Both branches settle on the actual native load/base naming flow, then
    // issue exactly one F5 and wait on passive, durable-store observations.
    const before = await savedRows(id);
    if (expectedPriorSHA256) {
      assert.deepEqual(before.filter(row => row.name === quickSlot).map(row => row.sha256), [expectedPriorSHA256]);
    } else assert.ok(!before.some(row => row.name === quickSlot));
    if (continuing) await expect(page.locator('#log')).toContainText('Loading last saved game', { timeout: 60000 });
    await page.waitForTimeout(2500);
    await expect(page.locator('#save-status')).toHaveText('');
    await page.locator('#canvas').focus(); await page.keyboard.press('F5');
    await expect(page.locator('#save-status')).toContainText('Saved in this browser', { timeout: 20000 });
    await expect.poll(async () => {
      const row = (await savedRows(id)).find(row => row.name === quickSlot);
      return Boolean(row && (!expectedPriorSHA256 || row.sha256 !== expectedPriorSHA256));
    }, { timeout: 20000 }).toBe(true);
    const rows = await savedRows(id, quickSlot); verifyRows(rows);
    const row = rows.find(row => row.name === quickSlot);
    return { sha256: row.sha256, bytes: Buffer.from(row.bytes), game: campaign(Buffer.from(row.bytes)) };
  };

  await fixtureCampaign(fixtureId);
  await expect(page.locator('#save-library-status')).toContainText('No saved games in this campaign.');
  await expect(page.locator('#resume-copy')).toBeDisabled();
  assert.deepEqual(await savedRows(fixtureId), []);
  // The native import input must refuse an invalid file extension; no save added.
  await page.locator('#import-save').setInputFiles({ name: 'fixture.invalid', mimeType: 'application/octet-stream', buffer: first.bytes });
  await expect(page.locator('#error')).toContainText('Select a native .sav or .asav file.');
  assert.deepEqual(await savedRows(fixtureId), []);
  await expect(page.locator('#resume-copy')).toBeDisabled();

  await prepare();
  // The log can retain a previous run's startup line; wait for the fresh
  // runtime state before sending native input in this repeated-launch lane.
  await expect(page.locator('#status')).toHaveText('Game running. Use the game’s Save menu or F5 to save your progress.', { timeout: 60000 });
  await clickNative(220, 200); await clickNative(320, 82); await clickNative(238, 344);
  await clickNative(320, 205);
  await page.locator('#text-keyboard-toggle').click();
  await page.locator('#game-text').fill('Fixture Base');
  await page.getByRole('button', { name: 'Send and Enter' }).click();
  await expect(page.locator('#text-keyboard')).toBeHidden();
  await page.waitForTimeout(1500);
  const alternate = await nativeF5(fixtureId);
  assert.equal(alternate.game.bases.length, 1);
  assert.equal(alternate.game.bases[0].name, 'Fixture Base');
  assert.notDeepEqual(alternate.game.bases, first.game.bases);
  assert.notEqual(alternate.sha256, first.sha256);
  await quitCampaign();
  const alternateExit = await inMemoryDiagnostics(); assert.equal(alternateExit.exitCode, 0); assert.equal(alternateExit.error, null);
  assert.equal(alternateExit.receipt.saveId, fixtureId);
  await expect(page.locator('#save-library-status')).toContainText('1 saved game(s)');
  await page.locator('#import-save').setInputFiles({ name: olderSlot, mimeType: 'application/octet-stream', buffer: first.bytes });
  await expect(page.locator('#save-library-status')).toContainText('2 saved game(s)');
  await expect(page.locator('#saved-slot')).toHaveValue(quickSlot);
  const originalSlots = await savedRows(fixtureId); verifyRows(originalSlots);
  assert.deepEqual(originalSlots.map(row => row.name), [quickSlot, olderSlot]);
  assert.equal(originalSlots.find(row => row.name === quickSlot).sha256, alternate.sha256);
  assert.equal(originalSlots.find(row => row.name === olderSlot).sha256, first.sha256);
  const selectedKey = originalSlots.find(row => row.name === olderSlot).key;

  // Exercise both changed metadata/digest and silently corrupt content cases.
  // After each negative, the source is restored via the same isolated seam;
  // the affirmative replay then proves that the restored two-slot fixture is
  // unchanged across the host recovery copy and subsequent native play/save.
  const sourceKeys = await projectNativeKeys();
  const rejected = [];
  for (const [label, declaredDigest] of [['stale', alternate.sha256], ['corrupt', first.sha256]]) {
    await selectSavedSlot(olderSlot);
    await expect(page.locator('#resume-copy')).toBeEnabled();
    await replaceFixtureSlot(selectedKey, first.sha256, alternate.bytes, declaredDigest);
    const altered = await savedRows(fixtureId), alteredSlot = altered.find(row => row.name === olderSlot);
    assert.equal(alteredSlot.sha256, declaredDigest); assert.equal(alteredSlot.bytesDigest, alternate.sha256);
    const requested = [];
    const record = req => requested.push(new URL(req.url()).pathname);
    page.on('request', record);
    try {
      await page.locator('#resume-copy').click();
      await expect(page.locator('#error')).toContainText('The selected save changed or was corrupted');
      await expect(page.locator('#start-runtime')).toBeHidden();
      await expect(page.locator('#save-id')).toHaveValue(fixtureId);
      await expect(page.locator('#game-stage')).toBeHidden();
      await expect(page.locator('#resume-copy')).toBeEnabled();
    } finally { page.off('request', record); }
    assert.deepEqual(requested, [], `${label} selection requested new resources`);
    assert.deepEqual(await projectNativeKeys(), sourceKeys, `${label} selection created a native save key`);
    assert.deepEqual(await savedRows(fixtureId), altered, `${label} selection modified source`);
    assert.deepEqual(await inMemoryDiagnostics(), alternateExit, `${label} selection changed last run evidence`);
    await replaceFixtureSlot(selectedKey, declaredDigest, first.bytes, first.sha256);
  await openSavedGames(); await page.locator('#saved-campaign').dispatchEvent('change');
    await expect(page.locator('#save-library-status')).toContainText('2 saved game(s)');
    await expect(page.locator('#resume-copy')).toBeEnabled();
    rejected.push({ case: label, engineRequests: requested.length, newNativeKeys: 0, priorRunUnchanged: true });
  }
  const restoredSlots = await savedRows(fixtureId); verifyRows(restoredSlots);
  assert.deepEqual(restoredSlots.map(({ version, ...row }) => row), originalSlots.map(({ version, ...row }) => row));
  // Explicitly select a nondefault, older native slot, not the current F5.
  await selectSavedSlot(quickSlot);
  await expect(page.locator('#saved-slot')).toHaveValue(quickSlot);
  await selectSavedSlot(olderSlot);
  await expect(page.locator('#saved-slot')).toHaveValue(olderSlot);
  await page.locator('#resume-copy').click();
  await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });
  await expect(page.locator('#save-id')).toHaveValue(/^resume-/);
  const multiResumeId = await page.locator('#save-id').inputValue();
  const copiedRows = await savedRows(multiResumeId); verifyRows(copiedRows);
  assert.equal(copiedRows.length, 1);
  assert.equal(copiedRows[0].name, olderSlot); assert.equal(copiedRows[0].sha256, first.sha256);
  await page.locator('#start-runtime').click();
  await expect(page.locator('#log')).toContainText('OpenXcom started successfully!', { timeout: 60000 });
  const olderRecovery = await nativeF5(multiResumeId, { continuing: true });
  assert.notEqual(olderRecovery.sha256, first.sha256, 'the selected older save must yield new native F5 bytes');
  assert.deepEqual(olderRecovery.game.bases, first.game.bases);
  assert.deepEqual(olderRecovery.game.funds, first.game.funds);
  assert.notDeepEqual(olderRecovery.game.bases, alternate.game.bases);
  const multiRecoveryReceipt = await inMemoryDiagnostics();
  assert.equal(multiRecoveryReceipt.receipt.saveId, multiResumeId);
  assert.deepEqual(multiRecoveryReceipt.receipt.resumeSelection, { path: olderSlot, sha256: first.sha256 });
  await quitCampaign();
  const multiEnd = await inMemoryDiagnostics();
  assert.equal(multiEnd.exitCode, 0); assert.equal(multiEnd.error, null);
  assert.equal(multiEnd.receipt.saveId, multiResumeId);
  assert.deepEqual(await savedRows(fixtureId), restoredSlots, 'Successful recovery modified either original slot');
  const continuedSlots = await savedRows(multiResumeId); verifyRows(continuedSlots);
  assert.deepEqual(continuedSlots.map(row => row.name), [quickSlot, olderSlot]);
  assert.equal(continuedSlots.find(row => row.name === olderSlot).sha256, first.sha256);
  assert.equal(continuedSlots.find(row => row.name === quickSlot).sha256, olderRecovery.sha256);
  observations.multiSlotRecovery = { olderSlot, defaultSlot: quickSlot, sourceSlotCount: 2,
    olderDigest: first.sha256, currentDigest: alternate.sha256, distinctCampaigns: true,
    explicitlySelected: true, isolatedMountedSlot: true, nativeF5Digest: olderRecovery.sha256,
    exactSelectedBasesAndFunds: true, sourceSlotsUnchanged: true, nativeExit: multiEnd.exitCode, invalidExtensionRefused: true,
    emptyCampaignResumeDisabled: true, rejected };
  // Additional isolated A05 geoscape-only native named-save-and-leave lane.
  // Exact stock coordinates previously exercised by the browser-engine smoke
  // (51bb94cc5a7018ac5c2b5eb2172d2571fb1ee0b9), not synthetic file creation.
  const a05Id = 'a05-safe', a05Name = 'a05-leave', a05Path = `${a05Name}.sav`;
  const a05CancelName = 'a05-cancel';
  const a05 = observations.safeNamedSave = { scope: 'ordinary nonironman idle geoscape',
    qualification: 'IN_PROGRESS', tactical: 'NOT_RUN', ironman: 'NOT_RUN',
    terminalCampaign: 'NOT_RUN', injectedWriteFailure: 'NOT_RUN', fullBrowserProcessRestart: 'NOT_RUN' };
  // Meta-data and independently measured bytes must agree. Check the exact
  // namespace from the real session receipt, not merely a suffix match.
  const a05VerifyRows = (rows, receipt) => {
    verifyRows(rows);
    for (const row of rows) {
      assert.deepEqual(row.key, [receipt.projectId, `${receipt.saveNamespace}.${receipt.saveId}`, row.name]);
      assert.ok(Number.isSafeInteger(row.version) && row.version >= 1);
    }
  };
  await fixtureCampaign(a05Id);
  await expect(page.locator('#save-library-status')).toContainText('No saved games in this campaign.');
  assert.deepEqual(await savedRows(a05Id), []);
  await prepare();
  await clickNative(220, 200); await clickNative(320, 82); await clickNative(238, 344);
  await clickNative(320, 205);
  await page.locator('#text-keyboard-toggle').click();
  await page.locator('#game-text').fill('Save Base');
  await page.getByRole('button', { name: 'Send and Enter' }).click();
  await expect(page.locator('#text-keyboard')).toBeHidden();
  // Native F5 is a deliberate earlier baseline, not a save-on-quit hook.
  const a05Baseline = await nativeF5(a05Id);
  assert.equal(a05Baseline.game.bases.length, 1);
  assert.equal(a05Baseline.game.bases[0].name, 'Save Base');
  assert.equal(a05Baseline.game.end, 0);
  const a05BaselineDiag = await inMemoryDiagnostics();
  assert.equal(a05BaselineDiag.receipt.saveId, a05Id);
  assert.equal(a05BaselineDiag.receipt.engine.variant, 'stock');
  assert.deepEqual(a05BaselineDiag.saves, [{ path: quickSlot, sha256: a05Baseline.sha256 }]);
  const a05BaselineRows = await savedRows(a05Id); a05VerifyRows(a05BaselineRows, a05BaselineDiag.receipt);
  assert.equal(a05BaselineRows.length, 1);
  assert.equal(a05BaselineRows[0].name, quickSlot);
  assert.equal(a05BaselineRows[0].sha256, a05Baseline.sha256);
  a05.baselineDigest = a05Baseline.sha256;

  // Open the normal native geoscape pause menu and use its Save Game button.
  // Cancellation is before confirmation; never infer that an entered save can
  // still be cancelled. Screens preserve the actual native UI if it differs.
  await page.locator('#canvas').focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await screenshot('a05-01-pause');
  await clickNative(256, 166); await screenshot('a05-02-save-list');
  await clickNative(200, 92);
  await page.locator('#text-keyboard-toggle').click();
  await page.locator('#game-text').fill(a05CancelName);
  await page.getByRole('button', { name: 'Send text', exact: true }).click();
  await page.locator('#game-text-close').click();
  await expect(page.locator('#text-keyboard')).toBeHidden();
  await page.waitForTimeout(500); await screenshot('a05-03-cancel-before-commit');
  // ListSaveState nonironman moves Cancel to x=180; 80x16 logical bounds,
  // center 220,180, doubled for the 640x400 framebuffer (440,360).
  await clickNative(440, 360); await screenshot('a05-04-cancelled-to-pause');
  await page.waitForTimeout(4500); // two periodic capture opportunities; no input
  assert.deepEqual(await savedRows(a05Id), a05BaselineRows, 'Cancelled native named save changed committed slots');
  await expect(page.locator('#game-stage')).toBeVisible();
  await expect(page.locator('#session-end')).toBeHidden();
  const a05CancelledDiag = await inMemoryDiagnostics();
  assert.equal(a05CancelledDiag.receipt.runId, a05BaselineDiag.receipt.runId);
  assert.deepEqual(a05CancelledDiag.saves, a05BaselineDiag.saves);
  a05.cancelBeforeConfirmation = { nativeFileAbsent: true, sourceSlotsUnchanged: true, sessionStillRunning: true };

  // From the still-open pause menu, explicitly choose a *fresh* save row.
  // Failed run 50805956914: after opening diagnostics beneath the game,
  // a05-05 and final screenshots both still showed native Pause, not the
  // Save list. clickNative maps a viewport box but does not restore scroll.
  // Observe the actual target before/after scrolling, and do not deliver a
  // pointer event unless its viewport point hits the canvas itself. The
  // failed run did not record scroll coordinates; don't assert its cause.
  a05.postDiagnosticHitChecks = [];
  const a05ClickAfterDiagnostics = async (label, x, y) => {
    const canvas = page.locator('#canvas');
    const measure = () => canvas.evaluate((el, point) => {
      const rect = el.getBoundingClientRect();
      const px = rect.left + point.x * rect.width / 640;
      const py = rect.top + point.y * rect.height / 400;
      const inViewport = px >= 0 && py >= 0 && px < innerWidth && py < innerHeight;
      const hit = inViewport ? document.elementFromPoint(px, py) : null;
      return { x: px, y: py, inViewport, hitsCanvas: hit === el,
        hitId: hit?.id ?? null, hitTag: hit?.tagName ?? null,
        width: rect.width, height: rect.height, scrollX, scrollY };
    }, { x, y });
    const before = await measure();
    await canvas.scrollIntoViewIfNeeded();
    await canvas.focus();
    const after = await measure();
    a05.postDiagnosticHitChecks.push({ label, nativeX: x, nativeY: y, before, after });
    assert.ok(after.width > 0 && after.height > 0 && after.inViewport && after.hitsCanvas,
      `Native ${label} point does not hit the actual game canvas`);
    await page.mouse.click(after.x, after.y);
    await page.waitForTimeout(1000);
  };
  await a05ClickAfterDiagnostics('pause Save Game', 256, 166);
  await screenshot('a05-05-save-list');
  await a05ClickAfterDiagnostics('new save row', 200, 92);
  await page.locator('#text-keyboard-toggle').click();
  await page.locator('#game-text').fill(a05Name);
  // Separate typed-name and Enter actions for a visible native intermediary.
  // Sending text alone cannot commit; preserve the existing one Enter gesture.
  await page.getByRole('button', { name: 'Send text', exact: true }).click();
  await expect(page.locator('#game-text')).toHaveValue('');
  await page.waitForTimeout(600);
  await screenshot('a05-05a-named-row-before-confirmation');
  assert.deepEqual(await savedRows(a05Id), a05BaselineRows, 'Typing a fresh name committed before confirmation');
  await page.getByRole('button', { name: 'Send and Enter' }).click();
  await expect(page.locator('#text-keyboard')).toBeHidden();
  // The host's generic status may still describe the earlier quicksave. The
  // pass predicate is a new committed named slot, not the pre-existing text.
  await expect.poll(async () => (await savedRows(a05Id)).some(row => row.name === a05Path), { timeout: 20000 }).toBe(true);
  await expect(page.locator('#save-status')).toContainText('Saved in this browser', { timeout: 20000 });
  const a05SavedWithBytes = await savedRows(a05Id, a05Path); a05VerifyRows(a05SavedWithBytes, a05BaselineDiag.receipt);
  const a05NamedRow = a05SavedWithBytes.find(row => row.name === a05Path);
  const a05NamedBytes = Buffer.from(a05NamedRow.bytes);
  assert.notEqual(a05NamedRow.sha256, a05Baseline.sha256);
  const a05Docs = parseAllDocuments(a05NamedBytes.toString());
  assert.equal(a05Docs.length, 2);
  assert.equal(a05Docs[0].toJSON().name, a05Name);
  const a05NamedGame = campaign(a05NamedBytes);
  assert.equal(a05NamedGame.end, 0);
  assert.deepEqual(a05NamedGame.bases, a05Baseline.game.bases);
  assert.deepEqual(a05NamedGame.funds, a05Baseline.game.funds);
  const a05SavedRows = a05SavedWithBytes.map(({ bytes, ...row }) => row);
  assert.deepEqual(a05SavedRows.map(row => row.name), [quickSlot, a05Path]);
  assert.deepEqual(a05SavedRows.find(row => row.name === quickSlot), a05BaselineRows[0]);
  const a05NamedDiag = await inMemoryDiagnostics();
  assert.equal(a05NamedDiag.receipt.runId, a05BaselineDiag.receipt.runId);
  assert.deepEqual(a05NamedDiag.saves.map(row => row.path).sort(), [quickSlot, a05Path].sort());
  assert.equal(a05NamedDiag.saves.find(row => row.path === a05Path).sha256, a05NamedRow.sha256);
  assert.equal(a05NamedDiag.saves.find(row => row.path === quickSlot).sha256, a05Baseline.sha256);
  assert.deepEqual(await savedRows(a05Id), a05SavedRows, 'New named row changed after committed readback');
  a05.namedSave = { path: a05Path, sha256: a05NamedRow.sha256, version: a05NamedRow.version,
    matchedNativeCapture: true, exactBaselineBasesAndFunds: true, baselineSlotUnchanged: true };
  await screenshot('a05-06-after-committed-save');

  // Only after verified persistence, use the ordinary native Abandon → Quit.
  // SaveGameState drained input before returning from the named save, so wait
  // on the committed digest, not a synthetic automatic save or quit sequence.
  await quitCampaign();
  const a05Exit = await inMemoryDiagnostics();
  assert.equal(a05Exit.exitCode, 0); assert.equal(a05Exit.error, null);
  assert.equal(a05Exit.receipt.runId, a05BaselineDiag.receipt.runId);
  assert.equal(a05Exit.receipt.saveId, a05Id);
  assert.equal(a05Exit.saves.find(row => row.path === a05Path).sha256, a05NamedRow.sha256);
  assert.deepEqual(await savedRows(a05Id), a05SavedRows, 'Ordinary native exit changed committed slots');
  await expect(page.locator('#session-end-saves')).toBeEnabled();
  a05.normalExit = { exitCode: 0, terminalError: null, retainedOriginalRows: true };

  // Fresh page and native runtime in the same offline browser context, not a
  // full browser restart. Select the named slot explicitly, into a copy.
  await expect.poll(async () => page.evaluate(() => navigator.serviceWorker.controller?.state ?? null)).toBe('activated');
  await page.close(); await context.setOffline(true);
  page = await context.newPage(); page.on('pageerror', error => errors.push(String(error)));
  await page.goto(url); await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();
  profile = page.locator('#strategic-profile');
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.deepEqual(await savedRows(a05Id), a05SavedRows, 'Offline page did not recover exact committed rows');
  await selectSavedCampaign(a05Id);
  await expect(page.locator('#save-id')).toHaveValue(a05Id);
  await selectSavedSlot(a05Path);
  await expect(page.locator('#saved-slot')).toHaveValue(a05Path);
  await page.locator('#resume-copy').click();
  await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });
  await expect(page.locator('#save-id')).toHaveValue(/^resume-/);
  const a05ResumeId = await page.locator('#save-id').inputValue();
  const a05CopiedRows = await savedRows(a05ResumeId); verifyRows(a05CopiedRows);
  assert.equal(a05CopiedRows.length, 1);
  assert.equal(a05CopiedRows[0].name, a05Path); assert.equal(a05CopiedRows[0].sha256, a05NamedRow.sha256);
  await page.locator('#start-runtime').click();
  await expect(page.locator('#log')).toContainText('OpenXcom started successfully!', { timeout: 60000 });
  // Legal subsequent native quicksave in the new stable loaded campaign;
  // this is not part of save-and-leave and is not sent by a polling loop.
  const a05Recovered = await nativeF5(a05ResumeId, { continuing: true });
  assert.notEqual(a05Recovered.sha256, a05NamedRow.sha256);
  assert.deepEqual(a05Recovered.game.bases, a05NamedGame.bases);
  assert.deepEqual(a05Recovered.game.funds, a05NamedGame.funds);
  const a05RecoveredDiag = await inMemoryDiagnostics();
  assert.equal(a05RecoveredDiag.receipt.saveId, a05ResumeId);
  assert.deepEqual(a05RecoveredDiag.receipt.resumeSelection, { path: a05Path, sha256: a05NamedRow.sha256 });
  await quitCampaign();
  const a05RecoveredExit = await inMemoryDiagnostics();
  assert.equal(a05RecoveredExit.exitCode, 0); assert.equal(a05RecoveredExit.error, null);
  assert.equal(a05RecoveredExit.receipt.saveId, a05ResumeId);
  assert.deepEqual(await savedRows(a05Id), a05SavedRows, 'Named continuation modified either original slot');
  const a05ContinuedRows = await savedRows(a05ResumeId); a05VerifyRows(a05ContinuedRows, a05RecoveredDiag.receipt);
  assert.deepEqual(a05ContinuedRows.map(row => row.name), [quickSlot, a05Path]);
  assert.equal(a05ContinuedRows.find(row => row.name === a05Path).sha256, a05NamedRow.sha256);
  assert.equal(a05ContinuedRows.find(row => row.name === quickSlot).sha256, a05Recovered.sha256);
  a05.namedResume = { explicitSelection: a05RecoveredDiag.receipt.resumeSelection, continuationId: a05ResumeId,
    newPageOffline: true, isolatedMountedSlot: true, exactNamedBasesAndFunds: true,
    freshNativeQuickDigest: a05Recovered.sha256, originalSlotsUnchanged: true, nativeExit: 0 };
  a05.qualification = 'PASS';
  // Return to the original campaign for the unchanged ModLab qualification.
  await selectSavedCampaign('campaign-1');
  await expect(page.locator('#save-id')).toHaveValue('campaign-1');
  await expect(page.locator('#saved-slot')).toHaveValue(quickSlot);

  // The actual instrumented engine is a second compiled executable. Validate
  // and play it from the same offline project and native save namespace.
  await page.locator('#prepare-validate').click();
  await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });
  await page.locator('#start-runtime').click();
  await expect(page.locator('#status')).toContainText('Validation complete.', { timeout: 60000 });
  const validation = await diagnostics('14-modlab-validation');
  assert.equal(validation.exitCode, 0); assert.equal(validation.error, null); assert.equal(validation.traceError, undefined);
  assert.equal(validation.receipt.engine.variant, 'modlab'); assert.equal(validation.receipt.mode, 'validate');
  assert.equal(validation.traceInspection.completeLoaderTrace, true);
  const events = validation.trace.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(events.length, validation.traceInspection.events);
  assert.ok(events.every((event, i) => event.correlation_id === validation.receipt.runId && event.sequence === i + 1));
  assert.ok(events.some(event => event.phase === 'validate-rulesets' && event.kind === 'snapshot' &&
    event.identity === 'STR_SF_SURVEY_TOOL' && event.operation === 'effective-rule'));
  assert.deepEqual(validation.receipt.source, offline.receipt.source);
  await screenshot('15-modlab-validation');
  await prepare('modlab'); await clickNative(220, 256, 2500); await clickNative(200, 92, 2500);
  await page.waitForTimeout(2500); await page.locator('#canvas').focus(); await page.keyboard.press('F5');
  await expect(page.locator('#save-status')).toContainText('Saved in this browser', { timeout: 20000 });
  const debugSave = await exportedSave('16-modlab-shared-save');
  assert.deepEqual(debugSave.game.bases, restored.game.bases); assert.deepEqual(debugSave.game.funds, restored.game.funds);
  await screenshot('17-modlab-shared-campaign'); await quitCampaign();
  const debug = await diagnostics('18-modlab-normal-exit');
  assert.equal(debug.exitCode, 0); assert.equal(debug.error, null); assert.equal(debug.traceError, undefined);
  assert.equal(debug.receipt.mode, 'debug'); assert.equal(debug.traceInspection.completeLoaderTrace, true);
  assert.equal(parse(debug.preferences.nativeOptions).options.soundVolume, 84);
  assert.deepEqual(debug.receipt.source, offline.receipt.source);
  observations.modlab = { offlineValidation: true, actualTraceEvents: events.length,
    validationRunId: validation.receipt.runId, sharedStockSaveLoaded: true, exactBasesAndFunds: true,
    nativeSaveSHA256: debugSave.sha256, independentSoundVolume: 84, normalExit: 0,
    debugTraceEvents: debug.traceInspection.events };
  await context.setOffline(false);
  // Exercise each non-default posture through the exact compiled native engine.
  // Each test uses a fresh campaign ID so the profile lock and save namespace
  // are exercised without mutating the established baseline campaign.
  const profileStartCases = [
    { id: 'aggressive-above-ground', overlay: 'sf-profile-aggressive', soldiers: 6, scientists: 2, engineers: 0, shells: 8,
      event: 'STR_SF_AGGRESSIVE_RELAY_RESPONSE', trigger: 'STR_SF_AGGRESSIVE_RELAY_RESPONSE_TRIGGER', funds: -25000, tags: ['sfRelayResurvey'] },
    { id: 'research-subsurface', overlay: 'sf-profile-research', soldiers: 2, scientists: 6, engineers: 0, shells: 6,
      event: 'STR_SF_SUBSURFACE_REVIEW', trigger: 'STR_SF_SUBSURFACE_REVIEW_TRIGGER', spawnedPersons: 1 },
    { id: 'seabased', overlay: 'sf-profile-seabased', soldiers: 3, scientists: 4, engineers: 1, shells: 8,
      event: 'STR_SF_SEABASED_RESUPPLY', trigger: 'STR_SF_SEABASED_RESUPPLY_TRIGGER', funds: 15000, tags: ['sfRelayResurvey'] },
    { id: 'undersea', overlay: 'sf-profile-undersea', soldiers: 2, scientists: 5, engineers: 1, shells: 6,
      event: 'STR_SF_UNDERSEA_SECOND_SIGNAL', trigger: 'STR_SF_UNDERSEA_SECOND_SIGNAL_TRIGGER', tags: ['sfSecondSignal'] },
    { id: 'orbital', overlay: 'sf-profile-orbital', soldiers: 2, scientists: 6, engineers: 0, shells: 8,
      event: 'STR_SF_ORBITAL_SIGNAL_WINDOW', trigger: 'STR_SF_ORBITAL_SIGNAL_WINDOW_TRIGGER', funds: -50000,
      tags: ['sfRelayResurvey', 'sfSecondSignal'] }
  ];
  const profileStartEvidence = [];
  let lastProfileSave = null, lastProfileDiagnostics = null;
  for (const spec of profileStartCases) {
    const campaignId = `profile-${spec.id}`;
    await page.locator('#save-id').fill(campaignId);
    await profile.selectOption(spec.id);
    await expect(profile).toHaveValue(spec.id);
    await prepare();
    await expect(page.locator('#status')).toHaveText('Game running. Use the game’s Save menu or F5 to save your progress.', { timeout: 60000 });
    await clickNative(220, 200); await clickNative(320, 82); await clickNative(238, 344); await clickNative(320, 205);
    await page.waitForTimeout(2500); // settle the native base-name dialog before forwarding text keys
    await page.locator('#text-keyboard-toggle').click();
    await page.locator('#game-text').fill('Profile Base');
    await page.getByRole('button', { name: 'Send and Enter' }).click();
    await expect(page.locator('#text-keyboard')).toBeHidden();
    await page.waitForTimeout(1500);
    const saved = await nativeF5(campaignId);
    await writeFile(`${evidence}/profile-${spec.id}.asav`, saved.bytes);
    lastProfileSave = saved;
    const base = saved.game.bases[0];
    assert.equal(saved.game.bases.length, 1, `${spec.id} must start one supported Aster base`);
    assert.equal(base.name, 'Profile Base');
    assert.equal(base.facilities.length, 5, `${spec.id} changed the shared opening facilities`);
    assert.equal(base.soldiers.length, spec.soldiers, `${spec.id} opening field team differs from the profile record`);
    assert.equal(base.scientists, spec.scientists, `${spec.id} opening analysis staff differs from the profile record`);
    assert.equal(base.engineers, spec.engineers, `${spec.id} opening engineering staff differs from the profile record`);
    assert.equal(base.items.STR_SF_SURVEY_SHELL, spec.shells, `${spec.id} opening survey supplies differ from the profile record`);
    assert.equal(base.crafts.length, 1, `${spec.id} must preserve the supported responder craft`);
    const saveHeader = parseAllDocuments(saved.bytes.toString()).map(doc => doc.toJSON()).find(value => Array.isArray(value?.mods));
    assert.ok(saveHeader?.mods.some(value => String(value).includes(`${spec.overlay} ver:`)),
      `${spec.id} native save must record its exact overlay`);
    const diag = await diagnostics(`profile-${spec.id}-receipt`);
    assert.equal(diag.receipt.profileId, spec.id);
    assert.ok(diag.receipt.profileOverlaySha256);
    assert.equal(diag.receipt.saveNamespace, `signal-frontier.${spec.id}`);
    const overlayPath = `user/mods/${spec.overlay}/Ruleset/30-strategy.rul`;
    const overlaySource = await page.evaluate(async path => {
      const { openIndexedStore } = await import('./workspace/indexeddb.mjs');
      const { openStoredRepository } = await import('./workspace/index.mjs');
      const store = await openIndexedStore();
      try {
        const project = await openStoredRepository({ store, projectId: 'signal-frontier' });
        const file = (await project.snapshot()).files.find(entry => entry.path === path);
        if (!file) throw new Error(`Selected project is missing ${path}`);
        return new TextDecoder().decode(file.bytes);
      } finally { store.close(); }
    }, overlayPath);
    const overlayRules = parse(overlaySource);
    const event = overlayRules.events?.find(value => value.name === spec.event);
    const trigger = overlayRules.eventScripts?.find(value => value.type === spec.trigger);
    assert.ok(event, `${spec.id} must package its declared follow-on event`);
    assert.deepEqual(trigger?.researchTriggers, { STR_SF_RELAY_RESEARCH: true });
    assert.deepEqual(trigger?.oneTimeSequentialEvents, [spec.event]);
    if ('funds' in spec) assert.equal(event.funds, spec.funds);
    if ('spawnedPersons' in spec) assert.equal(event.spawnedPersons, spec.spawnedPersons);
    if (spec.tags) assert.deepEqual(event.adhocMissionScriptTags, spec.tags);
    profileStartEvidence.push({ id: spec.id, overlay: spec.overlay, campaignId, nativeSaveSHA256: saved.sha256,
      profileOverlaySHA256: diag.receipt.profileOverlaySha256, saveNamespace: diag.receipt.saveNamespace,
      opening: { soldiers: base.soldiers.length, scientists: base.scientists, engineers: base.engineers,
        surveyShells: base.items.STR_SF_SURVEY_SHELL, facilities: base.facilities.length, crafts: base.crafts.length },
      overlayRecordedInNativeSave: true, followOnDefinition: 'PASS_SOURCE_SHAPE',
      followOnCampaignDelivery: 'NOT_RUN' });
    // Let the native save state finish draining its input queue before the
    // single Escape used by the normal-exit path, especially on slower hosts.
    await page.waitForTimeout(1500);
    await quitCampaign();
    const profileExit = await diagnostics(`profile-${spec.id}-normal-exit`);
    assert.equal(profileExit.exitCode, 0, `${spec.id} must exit cleanly`);
    assert.equal(profileExit.error, null, `${spec.id} must not report a terminal error`);
    assert.equal(profileExit.receipt.profileId, spec.id);
    assert.equal(profileExit.receipt.saveNamespace, `signal-frontier.${spec.id}`);
    lastProfileDiagnostics = profileExit;
    profileStartEvidence.at(-1).normalExit = { exitCode: profileExit.exitCode, profileId: profileExit.receipt.profileId };
    await profile.selectOption(spec.id === 'orbital' ? 'baseline' : 'orbital');
    await expect(profile).toHaveValue(spec.id);
    await expect(page.locator('#status')).toContainText('strategic profile is locked');

    // Reload the host page and cold-start a new native engine from this exact
    // profile save. The continuation copy keeps the original slot untouched;
    // verify that the native game and host receipt both recover the profile.
    await page.close();
    page = await context.newPage(); page.on('pageerror', error => errors.push(String(error)));
    await page.goto(url); await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();
    profile = page.locator('#strategic-profile');
    // The host's default campaign-1 already belongs to the earlier baseline
    // replay and is correctly profile-locked. Select this saved campaign ID
    // first so profile discovery uses its own namespace on the new page.
    await openSavedGames();
    await page.locator('#save-id').fill(campaignId);
    await page.locator('#save-id').dispatchEvent('change');
    await profile.selectOption(spec.id);
    await expect(profile).toHaveValue(spec.id);
    const originalProfileRows = await savedRows(campaignId);
    verifyRows(originalProfileRows);
    assert.deepEqual(originalProfileRows.map(row => ({ name: row.name, sha256: row.sha256 })),
      [{ name: '_quick_.asav', sha256: saved.sha256 }], `${spec.id} original native save must be present before recovery`);
    await expect(page.locator(`#saved-campaign option[value="${campaignId}"]`)).toHaveCount(1, { timeout: 30000 });
    const listedCampaigns = await page.locator('#saved-campaign option').evaluateAll(options => options.map(option => option.value));
    profileStartEvidence.at(-1).coldReloadDiscoveryProbe = { listedCampaigns, originalProfileRows };
    assert.ok(listedCampaigns.includes(campaignId),
      `${spec.id} native save row exists but the saved-campaign picker did not discover it: ${JSON.stringify(listedCampaigns)}`);
    await selectSavedCampaign(campaignId);
    await expect(page.locator('#save-id')).toHaveValue(campaignId);
    await selectSavedSlot('_quick_.asav');
    await expect(page.locator('#resume-copy')).toBeEnabled();
    await page.locator('#resume-copy').click();
    await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });
    const continuationId = await page.locator('#save-id').inputValue();
    assert.match(continuationId, /^resume-/);
    await page.locator('#start-runtime').click();
    await expect(page.locator('#log')).toContainText('OpenXcom started successfully!', { timeout: 60000 });
    await expect(page.locator('#log')).toContainText('Loading last saved game', { timeout: 60000 });
    await expect(page.locator('#status')).toHaveText('Game running. Use the game’s Save menu or F5 to save your progress.', { timeout: 60000 });
    const reloaded = await nativeF5(continuationId, { continuing: true, expectedPriorSHA256: saved.sha256 });
    await writeFile(`${evidence}/profile-${spec.id}-cold-reload.asav`, reloaded.bytes);
    assert.notEqual(reloaded.sha256, saved.sha256, `${spec.id} cold reload must create a new native save`);
    assert.equal(reloaded.game.bases[0].soldiers.length, spec.soldiers);
    assert.equal(reloaded.game.bases[0].scientists, spec.scientists);
    assert.equal(reloaded.game.bases[0].engineers, spec.engineers);
    assert.equal(reloaded.game.bases[0].items.STR_SF_SURVEY_SHELL, spec.shells);
    const reloadedHeader = parseAllDocuments(reloaded.bytes.toString()).map(doc => doc.toJSON())
      .find(value => Array.isArray(value?.mods));
    assert.ok(reloadedHeader?.mods.some(value => String(value).includes(`${spec.overlay} ver:`)),
      `${spec.id} cold-reloaded save must retain its profile overlay`);
    const reloadDiag = await diagnostics(`profile-${spec.id}-cold-reload-receipt`);
    assert.equal(reloadDiag.receipt.profileId, spec.id);
    assert.equal(reloadDiag.receipt.resumeSelection.path, '_quick_.asav');
    assert.equal(reloadDiag.receipt.resumeSelection.sha256, saved.sha256);
    await page.waitForTimeout(1500);
    await quitCampaign();
    const reloadExit = await diagnostics(`profile-${spec.id}-cold-reload-normal-exit`);
    assert.equal(reloadExit.exitCode, 0, `${spec.id} cold-reloaded runtime must exit cleanly`);
    assert.equal(reloadExit.receipt.profileId, spec.id);
    assert.deepEqual(await savedRows(campaignId), originalProfileRows,
      `${spec.id} cold reload must leave the original profile save byte-for-byte unchanged`);
    lastProfileSave = reloaded;
    lastProfileDiagnostics = reloadExit;
    profileStartEvidence.at(-1).coldReload = {
      sourceSaveSHA256: saved.sha256, continuationSaveSHA256: reloaded.sha256,
      continuationCampaignId: continuationId, overlayRecordedInNativeSave: true,
      exactOpeningState: true, resumeSelectionBoundToSource: true, normalExit: 0
    };
  }
  observations.strategicProfileNativeStarts = { allFiveOverlaysLoaded: true, allFiveNativeSavesReadBack: true,
    independentCampaignNamespaces: true, profileLockAfterSave: true, cases: profileStartEvidence };
  await page.evaluate(async () => {
    const { openIndexedStore } = await import('./workspace/indexeddb.mjs');
    const { openStoredRepository } = await import('./workspace/index.mjs');
    const store = await openIndexedStore(), project = await openStoredRepository({ store, projectId: 'signal-frontier' });
    const name = 'user/mods/signal-frontier/Ruleset/10-core.rul';
    const file = (await project.snapshot()).files.find(file => file.path === name);
    const bytes = new TextEncoder().encode(new TextDecoder().decode(file.bytes) + '\n# Actual working-copy edit for stale-build refusal\n');
    await project.writeFile(name, bytes, { expectedSha256: file.sha256 }); store.close();
  });
  // Observe page requests, including cache-backed fetches: a stale
  // source refusal must not request any engine manifest or resource.
  const refusedRequests = [];
  const recordRequest = req => refusedRequests.push(new URL(req.url()).pathname);
  page.on('request', recordRequest);
  try {
    await page.locator('#prepare-stock').click();
    await expect(page.locator('#error')).toContainText('Source has changed since this game artifact was built');
    await expect(page.locator('#error')).toContainText('Build generation: 0; saved generation: 1');
    await expect(page.locator('#status')).toHaveText('Rebuild required. No new game session was started.');
    await expect(page.locator('#start-runtime')).toBeHidden();
    await expect(page.locator('#prepare-stock')).toBeEnabled();
  } finally { page.off('request', recordRequest); }
  assert.deepEqual(refusedRequests, [], 'Stale preflight requested network/cache resources');
  const retained = await diagnostics('20-last-successful-diagnostics-after-refusal');
  assert.deepEqual(retained, lastProfileDiagnostics, 'Stale preflight discarded or changed previous run evidence');
  const retainedSave = await exportedSave('21-save-after-refusal');
  assert.equal(retainedSave.sha256, lastProfileSave.sha256);
  observations.editedSourceRejectsOldBuild = true;
  observations.stalePreflight = { engineAcquisitionRequests: refusedRequests,
    previousDiagnosticRun: retained.receipt.runId, previousDiagnosticsUnchanged: true,
    saveSHA256: retainedSave.sha256, saveUnchanged: true, newRuntimeStarted: false };
  await screenshot('19-edited-source-refused');
  assert.deepEqual(errors, []); observations.result = 'PASS';
} catch (error) {
  observations.result = 'FAIL'; observations.error = String(error); process.exitCode = 1;
  console.error('Rebuilt-stage Chromium replay failed:', error?.stack ?? String(error));
} finally {
  observations.pageErrors = errors;
  if (page && !page.isClosed()) {
    await screenshot('final'); observations.visibleError = await page.locator('#error').textContent().catch(() => null);
    observations.serviceWorker = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return { controller: navigator.serviceWorker.controller?.state ?? null,
        active: registration?.active?.state ?? null, installing: registration?.installing?.state ?? null,
        waiting: registration?.waiting?.state ?? null, caches: await caches.keys(),
        visibleStatus: document.getElementById('offline-state').textContent };
    }).catch(error => ({ observationError: String(error) }));
  }
  await writeFile(`${evidence}/pwa-observations.json`, JSON.stringify(observations, null, 2) + '\n');
  await browser.close(); await new Promise(resolve => server.close(resolve));
}
