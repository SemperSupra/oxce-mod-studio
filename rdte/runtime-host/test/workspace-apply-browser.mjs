// Exercise the real browser workspace and IndexedDB with two independent tabs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { packProject } from '../portable-project.mjs';
import { packZip } from '../portable-files.mjs';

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
  const context = await browser.newContext({ acceptDownloads:true });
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
  assert.equal(await first.locator('#load-workspace').isVisible(), true);
  assert.equal(await first.locator('#apply-workspace').isVisible(), false);
  await first.locator('#load-workspace').click();
  await first.getByText('Working copy loaded locally.').waitFor();
  assert.equal(await first.locator('#apply-workspace').isVisible(), true);
  await first.getByRole('button', { name:'Edit text note.txt' }).click();
  await first.locator('#editing-text').fill('local edit');
  await first.locator('#apply-edit').click();
  await first.getByText('Text edit applied locally.').waitFor();
  const guarded = () => first.evaluate(() => {
    const e = new Event('beforeunload', { cancelable:true });
    window.dispatchEvent(e); return e.defaultPrevented;
  });
  async function exportPackage() {
    const pending = first.waitForEvent('download');
    await first.locator('#save').click();
    const downloaded = await pending;
    await downloaded.path();
    assert.equal(await first.locator('#confirm-save').isVisible(), true);
  }
  await exportPackage();
  assert.equal(await guarded(), true);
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
  // Conflict preserves the pending download confirmation, the local draft and protection.
  assert.equal(await first.locator('#confirm-save').isVisible(), true);
  assert.equal(await guarded(), true);
  await first.getByRole('button', { name:'Edit text note.txt' }).click();
  assert.equal(await first.locator('#editing-text').inputValue(), 'local edit');
  await first.locator('#cancel-edit').click();
  await first.locator('#load-workspace').click();
  await first.getByText('Working copy loaded locally.').waitFor();
  assert.equal(await first.locator('#confirm-save').isVisible(), false);
  assert.equal(await guarded(), false);

  async function editLocal(text) {
    await first.getByRole('button', { name:'Edit text note.txt' }).click();
    await first.locator('#editing-text').fill(text);
    await first.locator('#apply-edit').click();
    await first.getByText('Text edit applied locally.').waitFor();
  }
  async function writeWorkspace(text) {
    await second.evaluate(async (text) => {
      const { openIndexedStore } = await import('/workspace/indexeddb.mjs');
      const { openStoredRepository } = await import('/workspace/index.mjs');
      const store = await openIndexedStore();
      try {
        const workspace = await openStoredRepository({ store, projectId:'guard-test' });
        const prior = (await workspace.snapshot()).files[0];
        await workspace.writeFiles([{path:prior.path, expectedSha256:prior.sha256, bytes:new TextEncoder().encode(text)}]);
      } finally { store.close(); }
    }, text);
  }
  async function readWorkspace() {
    return second.evaluate(async () => {
      const { openIndexedStore } = await import('/workspace/indexeddb.mjs');
      const { openStoredRepository } = await import('/workspace/index.mjs');
      const store = await openIndexedStore();
      try {
        const workspace = await openStoredRepository({ store, projectId:'guard-test' });
        return new TextDecoder().decode((await workspace.snapshot()).files[0].bytes);
      } finally { store.close(); }
    });
  }
  async function applyAndCheck(text) {
    await first.locator('#apply-workspace').click();
    await first.getByText('Files applied to the local working copy.', { exact:false }).waitFor();
    assert.equal(await readWorkspace(), text);
  }
  await editLocal('first local'); await exportPackage();
  await applyAndCheck('first local');
  assert.equal(await first.locator('#confirm-save').isVisible(), true);
  assert.equal(await guarded(), true);
  await first.locator('#apply-workspace').click();
  await first.getByText('No local changes to apply.').waitFor();
  assert.equal(await first.locator('#confirm-save').isVisible(), true);
  assert.equal(await guarded(), true);
  await first.getByRole('button', { name:'Edit text note.txt' }).click();
  await first.locator('#editing-text').fill('second local');
  assert.equal(await first.locator('#confirm-save').isVisible(), false);
  assert.equal(await guarded(), true);
  await first.locator('#apply-edit').click();
  await first.getByText('Text edit applied locally.').waitFor();
  await applyAndCheck('second local'); // prior success advanced the baseline
  await exportPackage();
  await first.locator('#confirm-save').click();
  assert.equal(await guarded(), false);

  // An explicitly replaced list is independent of the prior loaded baseline.
  await writeWorkspace('peer after success');
  await exportPackage();
  const packageBytes = Buffer.from(await packProject([{path:'note.txt', bytes:new TextEncoder().encode('from package')}]));
  await first.locator('#reopen summary').click();
  await first.locator('#bundle').setInputFiles({ name:'source.oxce-project.json', mimeType:'application/json', buffer:packageBytes });
  await first.getByText('Package verified and opened.').waitFor();
  assert.equal(await first.locator('#confirm-save').isVisible(), false);
  assert.equal(await guarded(), false);
  await applyAndCheck('from package');
  await writeWorkspace('peer before zip');
  await exportPackage();
  const zipBytes = Buffer.from(await packZip([{path:'note.txt', bytes:new TextEncoder().encode('from zip')}]).arrayBuffer());
  await first.locator('#zip').setInputFiles({ name:'source.zip', mimeType:'application/zip', buffer:zipBytes });
  await first.getByText('ZIP opened and verified.').waitFor();
  assert.equal(await first.locator('#confirm-save').isVisible(), false);
  assert.equal(await guarded(), true);
  await applyAndCheck('from zip');
  assert.equal(await guarded(), true);
  await first.locator('#clear').click();
  await first.getByText('List cleared.').waitFor();
  assert.equal(await first.locator('#confirm-save').isVisible(), false);
  assert.equal(await guarded(), false);
  await writeWorkspace('peer before new list');
  await first.locator('#files').setInputFiles({ name:'note.txt', mimeType:'text/plain', buffer:Buffer.from('new list') });
  await first.getByText('Files added.').waitFor();
  await applyAndCheck('new list');
  assert.equal(await guarded(), true);
  await context.close();
  console.log((process.env.BROWSER ?? 'chromium') + ' two-tab conflict and combined export/baseline state: PASS');
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve));
}
