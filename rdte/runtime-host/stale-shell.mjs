// Stale-shell recovery.
//
// After a deploy, a browser can keep running the previous release's shell:
// the service worker serves the cached shell files, while the on-demand
// release files that shell asks for are no longer on the server and answer
// 404. Without a way out, that is a dead end — the shell cannot load, and
// reloading just serves the same cached shell again.
//
// Detection is deliberately narrow. A load failure only becomes a recovery
// candidate when a release file (loaded through the checked release path)
// answers 404. Even then, recovery is offered only after a probe confirms
// that the server now serves a different release than the one this shell
// loaded: the probe requests release.json with a query string, which the
// service worker's fetch handler declines (it ignores requests with a
// search part), so the probe reaches the network instead of the cache.
// A transient 503, a 404 the live release also returns, or an unreachable
// probe all keep the plain error — no recovery is offered on a guess.

export const RELEASE_FILE_LOAD_FAILED = 'RELEASE_FILE_LOAD_FAILED';

// The one error type the checked release loader throws for a non-OK
// response, so callers can tell release-file failures apart from every
// other load problem (integrity mismatches keep their own error).
export function releaseFileLoadError({ status, url }) {
  const error = new Error(`Could not load a required release file (${status})`);
  error.code = RELEASE_FILE_LOAD_FAILED;
  error.status = status;
  error.releaseFile = url;
  return error;
}

export function isReleaseFileFailure(error) {
  return !!error && error.code === RELEASE_FILE_LOAD_FAILED && Number.isSafeInteger(error.status);
}

// Only a 404 on a release file can mean the file was removed by a deploy.
// Other statuses (500, 503, offline) are server or network conditions that
// a new shell would hit too.
export function isStaleShellCandidate(error) {
  return isReleaseFileFailure(error) && error.status === 404;
}

// A release is identified by the content hashes of the manifests it points
// at. Two releases with the same fingerprint serve the same release files.
export function releaseFingerprint(release) {
  if (!release || typeof release !== 'object') return null;
  const entry = value => value && typeof value.sha256 === 'string' ? value.sha256 : '';
  const parts = [
    typeof release.format === 'string' ? release.format : '',
    typeof release.projectId === 'string' ? release.projectId : '',
    entry(release.sourceSnapshot), entry(release.gameBuild), entry(release.cedar?.manifest),
    ...(Array.isArray(release.engines) ? release.engines.map(engine => entry(engine?.manifest)) : []),
    ...(Array.isArray(release.workspaceAdapter) ? release.workspaceAdapter.map(entry) : []),
  ];
  if (!parts.some(part => /^[a-f0-9]{64}$/.test(part))) return null;
  return parts.join(':');
}

// The query string is the bypass: sw.js returns early for requests whose
// URL has a search part, so this fetch is answered by the network.
export function staleShellProbeURL(base, token) {
  const url = new URL('./release.json', base);
  url.searchParams.set('stale-shell-check', String(token));
  return url;
}

// Verdicts: 'stale' (the server serves a different release than this
// shell loaded — or this shell could not load a release the server
// demonstrably has), 'current' (the server serves the same release, so
// the 404 is a plain missing file), 'unknown' (the probe could not
// establish either — offer nothing).
export async function checkForNewerRelease({ currentRelease, base, fetchImpl = globalThis.fetch,
  token = globalThis.crypto?.randomUUID?.() ?? String(Date.now()) } = {}) {
  if (typeof fetchImpl !== 'function' || !base) return 'unknown';
  let probed;
  try {
    const response = await fetchImpl(staleShellProbeURL(base, token),
      { credentials: 'omit', redirect: 'error', cache: 'no-store' });
    if (!response?.ok) return 'unknown';
    probed = await response.json();
  } catch { return 'unknown'; }
  if (probed?.format !== 'oxce-workshop/release/v1' || !Array.isArray(probed.engines)) return 'unknown';
  const fresh = releaseFingerprint(probed);
  if (!fresh) return 'unknown';
  const current = releaseFingerprint(currentRelease);
  if (!current) return 'stale';
  return fresh === current ? 'current' : 'stale';
}

// The recovery itself: unregister every service worker for this origin
// and delete every cache, then reload. With no worker and no cache, the
// reload is served entirely by the network — the new shell. Individual
// failures are tolerated; the reload happens regardless, because a plain
// reload is still better than staying on the dead end.
export async function loadNewVersion({ serviceWorker, cacheStorage, reload } = {}) {
  let unregistered = 0, cachesDeleted = 0;
  try {
    const registrations = typeof serviceWorker?.getRegistrations === 'function'
      ? await serviceWorker.getRegistrations()
      : typeof serviceWorker?.getRegistration === 'function'
        ? [await serviceWorker.getRegistration()].filter(Boolean) : [];
    for (const registration of registrations) {
      try { if (registration && await registration.unregister()) unregistered++; } catch {}
    }
  } catch {}
  try {
    if (typeof cacheStorage?.keys === 'function' && typeof cacheStorage?.delete === 'function') {
      for (const name of await cacheStorage.keys()) {
        try { if (await cacheStorage.delete(name)) cachesDeleted++; } catch {}
      }
    }
  } catch {}
  reload();
  return { unregistered, cachesDeleted, reloaded: true };
}

// DOM binder, injected like the other host feedback helpers so tests can
// drive it with a fake document. The button is a real control: clicking
// it runs onRecover exactly once per click and cannot double-fire while
// a recovery is in flight.
export function bindStaleShellRecovery(document, { onRecover } = {}) {
  const panel = document.getElementById('stale-shell-recovery');
  const button = document.getElementById('load-new-version');
  if (!panel || !button || typeof onRecover !== 'function') return { offer() {}, hide() {}, visible: () => false };
  const label = button.textContent;
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true; button.textContent = 'Loading the new version…';
    try { await onRecover(); }
    finally { button.disabled = false; button.textContent = label; }
  });
  return {
    offer() { panel.hidden = false; },
    hide() { panel.hidden = true; },
    visible: () => !panel.hidden,
  };
}
