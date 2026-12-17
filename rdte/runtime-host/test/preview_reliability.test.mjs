/* SPDX-License-Identifier: GPL-3.0-or-later
 * Offline isolation regression for the actual preview service worker.
 * Node built-ins only; this does not assert browser or gameplay acceptance.
 */
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const workerSource = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const urlKey = value => typeof value === 'string' ? value : value.url || String(value);

function fakeCacheStorage() {
  const data = new Map();
  return {
    has: async name => data.has(name),
    keys: async () => [...data.keys()],
    delete: async name => data.delete(name),
    open: async name => {
      if (!data.has(name)) data.set(name, new Map());
      const entries = data.get(name);
      return {
        match: async url => entries.get(urlKey(url))?.clone(),
        put: async (url, response) => { entries.set(urlKey(url), response.clone()); }
      };
    }
  };
}

function createWorker(storage, scope, release, contents, { corrupt = false } = {}) {
  const handlers = new Map();
  const network = { count: 0 };
  const expected = new TextEncoder().encode(contents);
  const manifest = { format: 'oxce-workshop/precache/v1', release,
    files: [{ url: 'index.html', sha256: sha256(expected), size: expected.byteLength, offline: true }] };
  const self = {
    registration: { scope }, location: { origin: new URL(scope).origin },
    clients: { matchAll: async () => [], claim: async () => {} },
    addEventListener: (name, handler) => handlers.set(name, handler)
  };
  const fetch = async input => {
    network.count++;
    const url = urlKey(input);
    if (url === new URL('precache.json', scope).href)
      return new Response(JSON.stringify(manifest), { status: 200 });
    if (url === new URL('index.html', scope).href)
      return new Response(corrupt ? 'corrupted' : contents, { status: 200 });
    throw new Error(`Unexpected network access: ${url}`);
  };
  const source = workerSource.replace('__RELEASE_ID__', release);
  assert.notEqual(source, workerSource, 'packager placeholder must exist');
  vm.runInNewContext(source, { self, caches: storage, fetch, URL, Response, crypto: webcrypto });
  async function lifecycle(name) {
    let pending;
    const handler = handlers.get(name);
    assert.ok(handler, `missing ${name} handler`);
    handler({ waitUntil: promise => { pending = promise; } });
    assert.ok(pending, `${name} did not register a completion promise`);
    await pending;
  }
  async function cachedContent() {
    let pending;
    handlers.get('fetch')({ request: new Request(new URL('index.html', scope)),
      respondWith: promise => { pending = promise; } });
    assert.ok(pending, 'expected a handled in-scope GET');
    return (await pending).text();
  }
  return { lifecycle, cachedContent, network, scope };
}

test('sibling scopes retain independent offline caches through update and install failure', async () => {
  const storage = fakeCacheStorage();
  const origin = 'https://example.invalid';
  const a = createWorker(storage, `${origin}/a/preview/`, 'a'.repeat(64), 'release A');
  const b = createWorker(storage, `${origin}/b/preview/`, 'b'.repeat(64), 'release B');
  await a.lifecycle('install'); await a.lifecycle('activate');
  await b.lifecycle('install'); await b.lifecycle('activate');
  assert.equal((await storage.keys()).length, 2, 'distinct scopes must retain both caches');
  const aFetches = a.network.count;
  assert.equal(await a.cachedContent(), 'release A');
  assert.equal(a.network.count, aFetches, 'A must work without network after B activates');
  const c = createWorker(storage, `${origin}/c/preview/`, 'a'.repeat(64), 'release C', { corrupt: true });
  await assert.rejects(c.lifecycle('install'), /Offline integrity check failed/);
  assert.equal((await storage.keys()).length, 2, 'failed C must not remove A/B');
  assert.equal(await a.cachedContent(), 'release A');
  assert.equal(await b.cachedContent(), 'release B');
  const a2 = createWorker(storage, `${origin}/a/preview/`, 'c'.repeat(64), 'release A2');
  await a2.lifecycle('install');
  assert.equal((await storage.keys()).length, 3, 'prior A persists until successful activation');
  await a2.lifecycle('activate');
  assert.equal((await storage.keys()).length, 2, 'same-scope stale A cleaned on activation');
  assert.equal(await a2.cachedContent(), 'release A2');
  assert.equal(await b.cachedContent(), 'release B');
});

test('corresponding-source naming and failed-persistence status are explicit', async () => {
  const packager = await readFile(new URL('../package-app.mjs', import.meta.url), 'utf8');
  const app = await readFile(new URL('../app.mjs', import.meta.url), 'utf8');
  assert.match(packager, /oxce-stock-corresponding-source\.tar\.gz/);
  assert.match(packager, /oxce-modlab-corresponding-source\.tar\.gz/);
  assert.match(packager, /\$\{downloadName\}/);
  assert.match(app, /else if \(saveConflict \|\| preferenceConflict\)/);
  assert.match(app, /Session ended with unsaved state/);
});
