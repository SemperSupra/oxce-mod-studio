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
  const files = [{ url: 'index.html', sha256: sha256(expected), size: expected.byteLength, offline: true }];
  release = sha256(JSON.stringify(files));
  const manifest = { format: 'oxce-workshop/precache/v1', release, files };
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
  vm.runInNewContext(source, { self, caches: storage, fetch, URL, Response, TextEncoder, crypto: webcrypto });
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
  assert.match(app, /describeSessionEnd\(\{ mode, result, persistenceFailed, saveConflict, preferenceConflict \}\)/);
  const { describeSessionEnd } = await import('../host-feedback.mjs');
  const normal = { mode: 'play', result: { exitCode: 0, saves: [{ path: 'example.asav' }] } };
  for (const reason of ['saveConflict', 'preferenceConflict', 'persistenceFailed']) {
    const ended = describeSessionEnd({ ...normal, [reason]: true });
    assert.equal(ended.kind, 'warning');
    assert.match(ended.status, /Session ended with unsaved state/);
    assert.doesNotMatch(ended.status, /saved games are kept/);
  }
});

import { textKeySequence, specialKeySequence, dispatchGameKeys, bindTouchTextInput } from '../touch-text-input.mjs';

test('touch text controls and module are included in the static workshop package', async () => {
  const [html, app, packager] = await Promise.all(['../index.html', '../app.mjs', '../package-app.mjs']
    .map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  for (const id of ['text-keyboard-toggle', 'text-keyboard', 'game-text', 'game-text-form',
    'game-text-send', 'game-text-backspace', 'game-text-escape', 'game-text-close']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.match(html, /inputmode="text"/);
  assert.match(app, /from '\.\/touch-text-input\.mjs'/);
  assert.ok(packager.includes("'touch-text-input.mjs'"));
});

test('all printable ASCII characters have a keydown, text and keyup', () => {
  for (let n = 32; n <= 126; n++) {
    const key = String.fromCharCode(n), events = textKeySequence(key);
    const core = events.filter(e => e.key !== 'Shift');
    assert.deepEqual(core.map(e => e.type), ['keydown', 'keypress', 'keyup']);
    assert.equal(core[1].key, key);
    assert.equal(core[1].charCode, n);
    assert.ok(core[0].code);
  }
  assert.deepEqual(textKeySequence('A!').map(e => e.key),
    ['Shift', 'A', 'A', 'A', 'Shift', 'Shift', '!', '!', '!', 'Shift']);
});

test('invalid input is rejected before any events are sent', () => {
  for (const value of ['abc🙂', 'ไทย', 'a\nb', 'x'.repeat(129), null]) {
    assert.throws(() => textKeySequence(value));
  }
  assert.throws(() => specialKeySequence('Unknown'));
  assert.deepEqual(specialKeySequence('Backspace').map(e => e.type), ['keydown', 'keyup']);
});

test('dispatch targets the canvas with bubbling keyboard events', () => {
  class Keyboard {
    constructor(type, options) { Object.assign(this, { type }, options); }
  }
  const received = [];
  dispatchGameKeys({ dispatchEvent: event => received.push(event) }, textKeySequence('a'), Keyboard);
  assert.deepEqual(received.map(e => e.type), ['keydown', 'keypress', 'keyup']);
  assert.ok(received.every(e => e.bubbles && e.cancelable));
  assert.equal(received[1].which, 97);
});

test('native input stays local until explicitly sent, and resets on session end', async () => {
  class Element extends EventTarget {
    constructor() { super(); this.hidden = true; this.value = ''; this.textContent = ''; this.attrs = {}; }
    setAttribute(k, v) { this.attrs[k] = v; }
    focus() { this.focused = true; }
    click() { this.dispatchEvent(new Event('click')); }
  }
  const ids = ['text-keyboard-toggle', 'text-keyboard', 'game-text', 'game-text-form',
    'game-text-error', 'game-text-send', 'game-text-backspace', 'game-text-escape', 'game-text-close', 'canvas'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  const sent = [], api = bindTouchTextInput({ getElementById: id => elements[id] }, seq => sent.push(seq));
  assert.equal(elements['text-keyboard-toggle'].hidden, true);
  api.setAvailable(true); elements['text-keyboard-toggle'].click();
  assert.equal(elements['text-keyboard'].hidden, false);
  assert.ok(elements['game-text'].focused);
  elements['game-text'].value = 'First Base';
  assert.equal(sent.length, 0);
  elements['game-text-send'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent[0].filter(e => e.type === 'keypress').map(e => e.key).join(''), 'First Base');
  elements['game-text'].value = '🙂'; elements['game-text-send'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 1);
  assert.ok(elements['game-text-error'].textContent);
  elements['game-text'].value = '';
  elements['game-text-backspace'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent[1][0].key, 'Backspace');
  elements['game-text-form'].dispatchEvent(new Event('submit', { cancelable: true }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent[2][0].key, 'Enter');
  assert.equal(elements['text-keyboard'].hidden, true);
  api.setAvailable(false);
  assert.equal(elements['text-keyboard-toggle'].hidden, true);
});
