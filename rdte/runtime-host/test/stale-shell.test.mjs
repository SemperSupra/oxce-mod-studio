import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseFileLoadError, isReleaseFileFailure, isStaleShellCandidate, releaseFingerprint,
  staleShellProbeURL, checkForNewerRelease, loadNewVersion, bindStaleShellRecovery } from '../stale-shell.mjs';

const hash = ch => ch.repeat(64);
function release(snapshot = 'a', build = 'b') {
  return { format: 'oxce-workshop/release/v1', projectId: 'signal-frontier',
    sourceSnapshot: { url: 'content/source-snapshot.json', sha256: hash(snapshot), size: 10 },
    gameBuild: { url: 'content/game-build.json', sha256: hash(build), size: 10 },
    cedar: { manifest: { url: 'cedar-delivery.json', sha256: hash('c'), size: 10 }, policy: {} },
    engines: [{ id: 'stock', manifest: { url: 'engines/stock/engine-entry.json', sha256: hash('d'), size: 10 } }],
    workspaceAdapter: [{ url: 'workspace/index.mjs', sha256: hash('e'), size: 10 }] };
}
const base = new URL('https://example.test/workshop/');
const fetchReturning = value => async () => ({ ok: true, status: 200, json: async () => value });

test('release file failures are typed, and only 404 is a stale-shell candidate', () => {
  const missing = releaseFileLoadError({ status: 404, url: 'content/objects/abc.bin' });
  assert.equal(missing.code, 'RELEASE_FILE_LOAD_FAILED');
  assert.equal(missing.status, 404);
  assert.equal(missing.releaseFile, 'content/objects/abc.bin');
  assert.match(missing.message, /404/);
  assert.equal(isReleaseFileFailure(missing), true);
  assert.equal(isStaleShellCandidate(missing), true);
  // A transient 503 is a server condition, never a stale shell.
  assert.equal(isStaleShellCandidate(releaseFileLoadError({ status: 503, url: 'content/objects/abc.bin' })), false);
  assert.equal(isStaleShellCandidate(releaseFileLoadError({ status: 500, url: 'x' })), false);
  // Integrity failures and unrelated errors are not release-file failures.
  assert.equal(isReleaseFileFailure(new Error('The downloaded file does not match this release')), false);
  assert.equal(isStaleShellCandidate(new Error('Could not load a required release file (404)')), false);
  assert.equal(isStaleShellCandidate(null), false);
  assert.equal(isStaleShellCandidate(undefined), false);
});

test('fingerprints identify a release by its manifest hashes', () => {
  assert.equal(releaseFingerprint(release()), releaseFingerprint(release()));
  assert.notEqual(releaseFingerprint(release()), releaseFingerprint(release('f')));
  assert.notEqual(releaseFingerprint(release()), releaseFingerprint(release('a', 'f')));
  assert.equal(releaseFingerprint(null), null);
  assert.equal(releaseFingerprint({ format: 'oxce-workshop/release/v1' }), null);
});

test('the probe URL carries a query string, so the service worker declines it', () => {
  const url = staleShellProbeURL(base, 'token-1');
  assert.equal(url.pathname, '/workshop/release.json');
  assert.equal(url.searchParams.get('stale-shell-check'), 'token-1');
  assert.ok(url.search.length > 1);
});

test('a different live release confirms the stale shell', async () => {
  const verdict = await checkForNewerRelease({ currentRelease: release(), base,
    fetchImpl: fetchReturning(release('f')), token: 't' });
  assert.equal(verdict, 'stale');
});

test('the same live release keeps the plain error (no recovery)', async () => {
  const verdict = await checkForNewerRelease({ currentRelease: release(), base,
    fetchImpl: fetchReturning(release()), token: 't' });
  assert.equal(verdict, 'current');
});

test('a shell that never loaded a release is stale when the server has one', async () => {
  const verdict = await checkForNewerRelease({ currentRelease: undefined, base,
    fetchImpl: fetchReturning(release()), token: 't' });
  assert.equal(verdict, 'stale');
});

test('unreachable, non-OK or malformed probes stay unknown (no recovery)', async () => {
  assert.equal(await checkForNewerRelease({ currentRelease: release(), base,
    fetchImpl: async () => { throw new Error('offline'); }, token: 't' }), 'unknown');
  // A 503 from the probe itself must not be mistaken for a new release.
  assert.equal(await checkForNewerRelease({ currentRelease: release(), base,
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => release('f') }), token: 't' }), 'unknown');
  // A 404 from the probe means the live site has no release either.
  assert.equal(await checkForNewerRelease({ currentRelease: release(), base,
    fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), token: 't' }), 'unknown');
  assert.equal(await checkForNewerRelease({ currentRelease: release(), base,
    fetchImpl: fetchReturning({ format: 'something-else' }), token: 't' }), 'unknown');
  assert.equal(await checkForNewerRelease({ currentRelease: release(), base,
    fetchImpl: fetchReturning({ format: 'oxce-workshop/release/v1', engines: [] }), token: 't' }), 'unknown');
});

test('the probe bypasses caches and sends no credentials', async () => {
  let seen;
  await checkForNewerRelease({ currentRelease: release(), base, token: 'tok',
    fetchImpl: async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => release() }; } });
  assert.equal(seen.url.searchParams.get('stale-shell-check'), 'tok');
  assert.equal(seen.init.cache, 'no-store');
  assert.equal(seen.init.credentials, 'omit');
  assert.equal(seen.init.redirect, 'error');
});

test('recovery unregisters workers, deletes caches, then reloads', async () => {
  const order = [];
  const serviceWorker = { getRegistrations: async () => [
    { unregister: async () => { order.push('unregister-1'); return true; } },
    { unregister: async () => { order.push('unregister-2'); return true; } },
  ] };
  const cacheStorage = { keys: async () => ['release-old', 'release-older'],
    delete: async name => { order.push('delete-' + name); return true; } };
  const result = await loadNewVersion({ serviceWorker, cacheStorage, reload: () => order.push('reload') });
  assert.deepEqual(order, ['unregister-1', 'unregister-2', 'delete-release-old', 'delete-release-older', 'reload']);
  assert.deepEqual(result, { unregistered: 2, cachesDeleted: 2, reloaded: true });
});

test('recovery still reloads when unregistration and cache deletion fail', async () => {
  let reloaded = false;
  const result = await loadNewVersion({
    serviceWorker: { getRegistrations: async () => { throw new Error('denied'); } },
    cacheStorage: { keys: async () => { throw new Error('denied'); } },
    reload: () => { reloaded = true; } });
  assert.equal(reloaded, true);
  assert.equal(result.reloaded, true);
});

test('recovery works with no service worker support at all', async () => {
  let reloaded = false;
  await loadNewVersion({ serviceWorker: undefined, cacheStorage: undefined, reload: () => { reloaded = true; } });
  assert.equal(reloaded, true);
});

test('the recovery button is a real control wired to the recovery action', async () => {
  const listeners = {};
  const button = { hidden: false, disabled: false, textContent: 'Load the new version',
    addEventListener: (name, fn) => { listeners[name] = fn; } };
  const panel = { hidden: true };
  const document = { getElementById: id => ({ 'stale-shell-recovery': panel, 'load-new-version': button })[id] };
  let calls = 0;
  const recovery = bindStaleShellRecovery(document, { onRecover: async () => { calls++; } });
  assert.equal(recovery.visible(), false);
  recovery.offer(); assert.equal(panel.hidden, false); assert.equal(recovery.visible(), true);
  await listeners.click();
  assert.equal(calls, 1);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, 'Load the new version');
  recovery.hide(); assert.equal(panel.hidden, true);
});

test('the recovery button cannot double-fire while recovery is in flight', async () => {
  const listeners = {};
  let release;
  const button = { hidden: false, disabled: false, textContent: 'Load the new version',
    addEventListener: (name, fn) => { listeners[name] = fn; } };
  const panel = { hidden: false };
  const document = { getElementById: id => ({ 'stale-shell-recovery': panel, 'load-new-version': button })[id] };
  let calls = 0;
  bindStaleShellRecovery(document, { onRecover: () => { calls++; return new Promise(resolve => { release = resolve; }); } });
  const first = listeners.click();
  await listeners.click();
  assert.equal(calls, 1);
  release(); await first;
  assert.equal(calls, 1);
});

test('missing recovery elements bind to a no-op', () => {
  const recovery = bindStaleShellRecovery({ getElementById: () => null }, { onRecover: () => {} });
  recovery.offer(); recovery.hide();
  assert.equal(recovery.visible(), false);
});
