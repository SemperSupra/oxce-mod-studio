const assert = require('node:assert/strict');
const http = require('node:http');
const {once} = require('node:events');
const path = require('node:path');
const {webkit} = require('playwright');

const profile = path.resolve(process.argv[2]);
const worker = `
const name = 'cedar-b3';
const key = marker => new URL('/markers/' + marker, self.location.origin).href;
async function read(cache, marker) {
  const response = await cache.match(key(marker));
  return response ? response.text() : null;
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(name);
  await cache.put(key('install'), new Response('installed'));
  const installed = await read(cache, 'install');
  await cache.put(key('install-readback'), new Response(JSON.stringify(installed)));
  const witness = await fetch('/install-witness', {method: 'POST', body: JSON.stringify(installed)});
  if (!witness.ok) throw new Error('install readback witness failed');
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== 'navigate' || url.pathname !== '/probe') return;
  event.respondWith((async () => {
    const cache = await caches.open(name);
    const values = {};
    for (const marker of ['install', 'install-readback', 'page']) values[marker] = await read(cache, marker);
    return new Response(JSON.stringify(values), {headers: {'content-type': 'text/plain'}});
  })());
});
`;
const requests = [];
let installWitness;
const server = http.createServer((request, response) => {
  requests.push(request.url);
  response.setHeader('cache-control', 'no-store');
  if (request.method === 'POST' && request.url === '/install-witness') {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      installWitness = body;
      response.writeHead(204).end();
    });
  } else if (request.url === '/worker.js') {
    response.setHeader('content-type', 'text/javascript');
    response.end(worker);
  } else {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><title>Cedar WebKit CacheStorage probe</title>');
  }
});

async function main() {
  let context;
  const receipt = {node: process.version, playwright: require('playwright/package.json').version};
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    context = await webkit.launchPersistentContext(profile, {headless: true});
    const page = await context.newPage();
    await page.goto(origin);
    receipt.page = await page.evaluate(async () => {
      await navigator.serviceWorker.register('/worker.js');
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, {once: true}));
      }
      const cache = await caches.open('cedar-b3');
      await cache.put('/markers/page', new Response('written by page'));
      const values = {};
      for (const marker of ['install', 'install-readback', 'page']) {
        const response = await cache.match('/markers/' + marker);
        values[marker] = response ? await response.text() : null;
      }
      return values;
    });
    const probe = async tab => {
      const response = await tab.goto(origin + '/probe');
      assert.equal(response.status(), 200);
      return JSON.parse(await tab.locator('body').innerText());
    };
    receipt.workerBeforeRestart = await probe(page);
    await context.close();
    context = undefined;
    await new Promise(resolve => server.close(resolve));
    await assert.rejects(fetch(origin), error => error.cause?.code === 'ECONNREFUSED');
    receipt.originStoppedBeforeReopen = true;
    context = await webkit.launchPersistentContext(profile, {headless: true});
    receipt.workerAfterRestart = await probe(await context.newPage());
    const expected = {install: 'installed', 'install-readback': '"installed"', page: 'written by page'};
    assert.equal(installWitness, expected['install-readback']);
    assert.deepEqual(receipt.page, expected);
    assert.deepEqual(receipt.workerBeforeRestart, expected);
    assert.deepEqual(receipt.workerAfterRestart, expected);
    receipt.status = 'PASS';
  } catch (error) {
    receipt.status = 'FAIL';
    receipt.error = error.stack;
    process.exitCode = 1;
  } finally {
    if (context) await context.close();
    if (server.listening) server.close();
    receipt.installWitness = installWitness;
    receipt.originRequests = requests;
    console.log(JSON.stringify(receipt, null, 2));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
