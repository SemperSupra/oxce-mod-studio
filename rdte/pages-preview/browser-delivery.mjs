import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const site = resolve(process.env.PWA_DIRECTORY);
const output = resolve(process.env.EVIDENCE_DIR);
const read = name => readFile(resolve(site, name));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const baseline = JSON.parse(await read('precache.json'));
const release = JSON.parse(await read('release.json'));
const replacement = structuredClone(baseline);
const updatedCSS = Buffer.concat([await read('styles.css'), Buffer.from('\n/* delivery qualification revision */\n')]);
const updatedEntry = replacement.files.find(file => file.url === 'styles.css');
Object.assign(updatedEntry, { sha256: hash(updatedCSS), size: updatedCSS.length });
replacement.release = hash(JSON.stringify(replacement.files));
assert.notEqual(replacement.release, baseline.release);
const updatedWorker = (await read('sw.js')).toString().replace(baseline.release, replacement.release);
const types = {
  '.html': 'text/html', '.css': 'text/css', '.mjs': 'application/javascript',
  '.js': 'application/javascript', '.json': 'application/json',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};
let alphaMode = 'baseline';
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const match = url.pathname.match(/^\/(alpha|beta)\/(.*)$/);
    if (!match) { res.writeHead(404).end(); return; }
    const name = decodeURIComponent(match[2]) || 'index.html';
    const file = resolve(site, name);
    if (!file.startsWith(site + sep)) { res.writeHead(404).end(); return; }
    let data;
    if (match[1] === 'alpha' && alphaMode !== 'baseline') {
      if (name === 'precache.json') data = JSON.stringify(replacement);
      if (name === 'sw.js') data = updatedWorker;
      if (name === 'styles.css' && alphaMode === 'valid') data = updatedCSS;
    }
    const body = data ?? await readFile(file);
    res.writeHead(200, {
      'content-type': types[extname(name)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    }).end(body);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;
const alpha = `${origin}/alpha/`;
const beta = `${origin}/beta/`;
const cacheName = (scope, id) => `oxce-workshop-release-${encodeURIComponent(scope)}-${id}`;
const a1 = cacheName(alpha, baseline.release);
const b1 = cacheName(beta, baseline.release);
const a2 = cacheName(alpha, replacement.release);
const browser = await chromium.launch();
const context = await browser.newContext({ acceptDownloads: true });

async function open(scope) {
  const page = await context.newPage();
  await page.goto(scope);
  await page.waitForFunction(scope => navigator.serviceWorker.controller?.scriptURL === scope + 'sw.js',
    scope, { timeout: 90000 });
  return page;
}

async function cacheKeys(page) {
  return (await page.evaluate(() => caches.keys())).sort();
}

async function waitForCaches(page, expected) {
  const wanted = expected.sort().join('\n');
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if ((await cacheKeys(page)).join('\n') === wanted) return;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.deepEqual(await cacheKeys(page), expected);
}

async function update(page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Worker update timed out')), 90000);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        const observe = () => {
          if (worker.state === 'installed' || worker.state === 'redundant') {
            clearTimeout(deadline);
            resolve(worker.state);
          }
        };
        worker.addEventListener('statechange', observe);
        observe();
      }, { once: true });
      registration.update().catch(reject);
    });
  });
}

try {
  const first = await open(alpha);
  const sibling = await open(beta);
  assert.deepEqual(await cacheKeys(sibling), [a1, b1].sort());
  const downloads = [];
  for (const source of release.sourceDownloads) {
    const waiting = first.waitForEvent('download', { timeout: 90000 });
    await first.getByRole('button', { name: source.label, exact: true }).click();
    const download = await waiting;
    assert.equal(download.suggestedFilename(), source.name);
    const digest = createHash('sha256');
    let bytes = 0;
    for await (const chunk of createReadStream(await download.path())) {
      bytes += chunk.length;
      digest.update(chunk);
    }
    const sha256 = digest.digest('hex');
    assert.equal(bytes, source.size);
    assert.equal(sha256, source.sha256);
    downloads.push({ name: source.name, bytes, sha256 });
    await download.delete();
  }

  alphaMode = 'corrupt';
  assert.equal(await update(first), 'redundant');
  assert.deepEqual(await cacheKeys(sibling), [a1, b1].sort());

  alphaMode = 'valid';
  assert.equal(await update(first), 'installed');
  assert.deepEqual(await cacheKeys(sibling), [a1, a2, b1].sort());
  await first.close();
  await waitForCaches(sibling, [a2, b1]);
  const updated = await open(alpha);
  await new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
  for (const [page, scope, changed] of [[updated, alpha, true], [sibling, beta, false]]) {
    const response = await page.reload();
    assert.equal(response.url(), scope);
    assert.equal(response.fromServiceWorker(), true);
    assert.equal(await page.evaluate(async () => (await (await fetch('styles.css')).text())
      .includes('delivery qualification revision')), changed);
  }
  await writeFile(resolve(output, 'delivery-controls.json'), JSON.stringify({
    browser: browser.version(), baseline: baseline.release, syntheticUpdate: replacement.release,
    separateScopeCaches: true, corruptUpdateRejected: true, siblingCachePreserved: true,
    bothReopenedWithOriginDown: true, downloads,
  }, null, 2) + '\n');
} finally {
  await browser.close();
  server.close();
}
