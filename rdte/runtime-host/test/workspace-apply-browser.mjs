// Exercise the real browser workspace and IndexedDB with two independent tabs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';

const runtime = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const transport = fileURLToPath(new URL('../../studio-git-transport/src/', import.meta.url)).replace(/\/$/, '');
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const isWorkspace = path.startsWith('/workspace/');
    const root = isWorkspace ? transport : runtime;
    const relative = isWorkspace ? path.slice('/workspace/'.length) : path.slice(1);
    const file = resolve(root, relative);
    if (!file.startsWith(root + sep)) throw Error('Outside root');
    const bytes = await readFile(file);
    res.writeHead(200, { 'Content-Type':({ '.mjs':'text/javascript', '.html':'text/html', '.css':'text/css' })[extname(file)] ?? 'application/octet-stream' });
    res.end(bytes);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port + '/portable-project.html?project=guard-test';
const engine = { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'];
if (!engine) throw Error('Unknown browser');
const browser = await engine.launch();
try {
  const context = await browser.newContext();
  const first = await context.newPage();
  first.on('dialog', dialog => dialog.accept());
  await first.goto(url);
  await first.evaluate(async () => {
    const { openIndexedStore } = await import('/workspace/indexeddb.mjs');
    const { openRepository } = await import('/workspace/index.mjs');
    const store = await openIndexedStore();
    try {
      await openRepository({ store, projectId:'guard-test', repository:'https://example.com/project',
        commit:'a'.repeat(40), files:[{path:'note.txt', bytes:new TextEncoder().encode('original')}] });
    } finally { store.close(); }
  });
  await first.locator('#load-workspace').click();
  await first.getByText('Working copy loaded locally.').waitFor();
  await first.getByRole('button', { name:'Edit text note.txt' }).click();
  await first.locator('#editing-text').fill('local edit');
  await first.locator('#apply-edit').click();
  await first.getByText('Text edit applied locally.').waitFor();
  const second = await context.newPage();
  await second.goto(url);
  await second.evaluate(async () => {
    const { openIndexedStore } = await import('/workspace/indexeddb.mjs');
    const { openStoredRepository } = await import('/workspace/index.mjs');
    const store = await openIndexedStore();
    try {
      const workspace = await openStoredRepository({ store, projectId:'guard-test' });
      const prior = (await workspace.snapshot()).files[0];
      await workspace.writeFiles([{path:prior.path, expectedSha256:prior.sha256, bytes:new TextEncoder().encode('other edit')}]);
    } finally { store.close(); }
  });
  await first.locator('#apply-workspace').click();
  await first.getByText('Working copy changed: note.txt', { exact:false }).waitFor();
  const current = await second.evaluate(async () => {
    const { openIndexedStore } = await import('/workspace/indexeddb.mjs');
    const { openStoredRepository } = await import('/workspace/index.mjs');
    const store = await openIndexedStore();
    try {
      const workspace = await openStoredRepository({ store, projectId:'guard-test' });
      return new TextDecoder().decode((await workspace.snapshot()).files[0].bytes);
    } finally { store.close(); }
  });
  assert.equal(current, 'other edit');
  await context.close();
  console.log((process.env.BROWSER ?? 'chromium') + ' two-tab conflict: PASS');
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve));
}
