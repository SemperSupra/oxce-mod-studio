const shellPath = '/cold.html';
const cacheName = 'cedar-fixed-shell-v1';

async function verifiedBytes(response) {
  if (!response?.ok) throw new Error('shell unavailable');
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, octet => octet.toString(16).padStart(2, '0')).join('');
  if (hex !== pin) throw new Error('shell digest');
  return bytes;
}

function shellResponse(bytes) {
  return new Response(bytes, {headers: {
    'content-type': 'text/html;charset=utf-8',
    'content-security-policy': policy,
    'cache-control': 'no-store',
  }});
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(shellPath, {cache: 'no-store', redirect: 'error'});
    const bytes = await verifiedBytes(response);
    await (await caches.open(cacheName)).put(shellPath, shellResponse(bytes));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== 'navigate' || url.origin !== self.location.origin ||
      url.pathname !== shellPath || url.search) return;
  event.respondWith((async () => {
    try {
      const cached = await (await caches.open(cacheName)).match(shellPath);
      return shellResponse(await verifiedBytes(cached));
    } catch (error) {
      return new Response(error.message, {status: 503, headers: {
        'content-type': 'text/plain;charset=utf-8',
        'content-security-policy': "default-src 'none'",
      }});
    }
  })());
});
