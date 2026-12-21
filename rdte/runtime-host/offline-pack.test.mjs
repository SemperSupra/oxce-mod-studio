import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash, webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const source = await readFile(new URL('./sw.js', import.meta.url), 'utf8');
async function fixture(tamper = false) {
  const scope = 'https://example.test/app/', bodies = { 'index.html': 'shell', 'content/a': 'project',
    'engines/stock/a': 'stock', 'engines/modlab/a': 'modlab' };
  const files = Object.entries(bodies).map(([url, body]) => ({
    url, sha256: hash(body), size: Buffer.byteLength(body), offline: url === 'index.html',
    ...(url === 'index.html' ? {} : { onDemand: url.startsWith('content') ? 'content' : 'engine:' + url.split('/')[1] })
  }));
  const release = hash(JSON.stringify(files)), handlers = {}, fetched = [], messages = [], cache = new Map();
  const storage = { async open() { return { async match(url) { return cache.get(String(url))?.clone(); },
    async put(url, response) { cache.set(String(url), response.clone()); } }; }, async delete() {}, async has() { return true; } };
  const self = { registration: { scope }, location: { origin: 'https://example.test' },
    clients: { async matchAll() { return []; } }, addEventListener(name, fn) { handlers[name] = fn; } };
  const fetch = async url => {
    const path = String(url).slice(scope.length); fetched.push(path);
    if (path === 'precache.json') return Response.json({ format: 'oxce-workshop/precache/v1', release, files: tamper ? files.slice(1) : files });
    return new Response(bodies[path] ?? 'missing', { status: path in bodies ? 200 : 404 });
  };
  runInNewContext(source.replace('__RELEASE_ID__', release), { self, caches: storage, fetch,
    URL, Response, TextEncoder, crypto: webcrypto, Uint8Array });
  async function fire(name, data = {}) {
    let pending;
    handlers[name]({ ...data, waitUntil(p) { pending = p; } });
    if (pending) await pending;
  }
  return { fire, fetched, messages, source: { url: scope, postMessage(m) { messages.push(m); } } };
}
test('installs only shell, saves only selected game and project', async () => {
  const f = await fixture(); await f.fire('install');
  assert.deepEqual(f.fetched.sort(), ['index.html', 'precache.json']);
  await f.fire('message', { source: f.source, data: { type: 'save-offline-pack', engine: 'stock', urls: ['content/a', 'engines/stock/a'] } });
  assert(f.fetched.includes('content/a')); assert(f.fetched.includes('engines/stock/a'));
  assert(!f.fetched.includes('engines/modlab/a'));
  assert.equal(f.messages.at(-1).type, 'pack-ready');
});
test('rejects a manifest whose contents do not match the release identity', async () => {
  const f = await fixture(true); await assert.rejects(f.fire('install'), /Invalid release cache manifest/);
});
