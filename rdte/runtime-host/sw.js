/* Cache only the exact public static release. No API/auth/source-write routes. */
const PREFIX = 'oxce-workshop-release-' + encodeURIComponent(self.registration.scope) + '-';
const RELEASE_ID = '__RELEASE_ID__'; // replaced by the release packager
const activeCache = PREFIX + RELEASE_ID;
async function report(type, detail) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  clients.filter(client => client.url.startsWith(self.registration.scope))
    .forEach(client => client.postMessage({ type, release: RELEASE_ID, ...detail }));
}
async function digest(bytes) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join(''); }
function localURL(path) {
  if (typeof path !== 'string' || path.includes('\\') || path.includes('%') || path.split('/').some(x => !x || x === '.' || x === '..')) throw new Error('Invalid release cache path');
  const url = new URL(path, self.registration.scope);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope) || url.search || url.hash) throw new Error('Cache entry escaped release scope');
  return url.href;
}
async function readManifest() {
  const response = await fetch(new URL('precache.json', self.registration.scope), { cache: 'no-store', credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error('No complete release cache manifest');
  const manifest = await response.json();
  if (manifest.format !== 'oxce-workshop/precache/v1' || manifest.release !== RELEASE_ID ||
      !/^[a-f0-9]{64}$/.test(manifest.release) || !Array.isArray(manifest.files) || manifest.files.length > 20000 ||
      await digest(new TextEncoder().encode(JSON.stringify(manifest.files))) !== RELEASE_ID)
    throw new Error('Invalid release cache manifest');
  const seen = new Set();
  for (const entry of manifest.files) {
    const url = localURL(entry.url);
    if (seen.has(url) || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.size) ||
        entry.size < 0 || entry.size > 512 * 1024 * 1024) throw new Error('Invalid cache entry');
    seen.add(url);
  }
  return manifest;
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const manifest = await readManifest();
  const name = activeCache, cache = await caches.open(name);
  const complete = await cache.match(new URL('__release_identity__', self.registration.scope));
  if (complete && await complete.text() === name) return;
  try {
    const files = manifest.files.filter(entry => entry.offline !== false);
    let next = 0, completeCount = 0, failure;
    await Promise.allSettled(Array.from({ length: Math.min(8, files.length) }, async () => {
      try { while (!failure && next < files.length) {
        const entry = files[next++], url = localURL(entry.url);
        const fetched = await fetch(url, { credentials: 'omit', redirect: 'error' });
        if (!fetched.ok) throw new Error(`Missing offline file: ${entry.url}`);
        const bytes = await fetched.clone().arrayBuffer();
        if (bytes.byteLength !== entry.size || await digest(bytes) !== entry.sha256) throw new Error(`Offline integrity check failed: ${entry.url}`);
        await cache.put(url, fetched); completeCount++;
        if (!failure && (completeCount % 25 === 0 || completeCount === files.length)) await report('offline-progress', { complete: completeCount, total: files.length });
      } } catch (error) { failure ??= error; throw error; }
    }));
    if (failure) throw failure;
    await cache.put(new URL('__release_identity__', self.registration.scope), new Response(name));
  } catch (error) { await caches.delete(name); await report('offline-failed', { error: error.message }); throw error; }
  // Do not skipWaiting: an active game keeps its complete current release.
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  if (!await caches.has(activeCache)) throw new Error('Release was not completely cached');
  const cache = await caches.open(activeCache);
  const complete = await cache.match(new URL('__release_identity__', self.registration.scope));
  if (!complete || await complete.text() !== activeCache) throw new Error('Release cache has no verified completion marker');
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== activeCache) await caches.delete(name);
  await self.clients.claim();
  await report('offline-ready', {});
})()));
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope) || url.search) return;
  event.respondWith((async () => {
    if (await caches.has(activeCache)) {
      const cache = await caches.open(activeCache);
      const key = request.mode === 'navigate' && url.href === self.registration.scope ? new URL('index.html', self.registration.scope).href : request;
      const stored = await cache.match(key);
      if (stored) return stored;
    }
    return fetch(request); // unlisted responses are never added to the cache
  })());
});

// Optional packs contain only entries bound to this release's manifest.
self.addEventListener('message', event => {
  if (event.data?.type !== 'save-offline-pack' || !['stock', 'modlab'].includes(event.data.engine) ||
      !event.source?.url?.startsWith(self.registration.scope)) return;
  event.waitUntil((async () => {
    const send = (type, detail = {}) => event.source.postMessage({ type, ...detail });
    try {
      const manifest = await readManifest(), cache = await caches.open(activeCache);
      const entries = manifest.files.filter(f => f.onDemand === 'content' || f.onDemand === 'engine:' + event.data.engine);
      const urls = entries.map(e => e.url);
      if (!Array.isArray(event.data.urls) || JSON.stringify([...event.data.urls].sort()) !== JSON.stringify([...urls].sort())) throw new Error('Offline plan mismatch');
      let next = 0, complete = 0, failure;
      await Promise.allSettled(Array.from({ length: Math.min(8, entries.length) }, async () => {
        try {
          while (!failure && next < entries.length) {
            const entry = entries[next++], url = localURL(entry.url);
            if (!await cache.match(url)) {
              const response = await fetch(url, { credentials: 'omit', redirect: 'error' });
              if (!response.ok) throw new Error('Offline file unavailable');
              const bytes = await response.clone().arrayBuffer();
              if (bytes.byteLength !== entry.size || await digest(bytes) !== entry.sha256) throw new Error('Offline integrity check failed');
              await cache.put(url, response);
            }
            send('pack-progress', { complete: ++complete, total: entries.length });
          }
        } catch (error) { failure ??= error; throw error; }
      }));
      if (failure) throw failure;
      send('pack-ready');
    } catch { send('pack-failed'); }
  })());
});
