// Synthetic browser journey. Install Playwright separately in the test runner.
import { createServer } from 'node:http';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit, devices } from 'playwright';
import { packZip, unpackZip } from '../portable-files.mjs';
import { digest } from '../portable-project.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const types = { '.html':'text/html', '.css':'text/css', '.mjs':'text/javascript', '.py':'text/plain' };
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!path.startsWith(root + sep)) throw Error('Outside root');
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port + '/portable-project.html';
const enc = new TextEncoder(), dec = new TextDecoder();
const fixture = [
  { path:'notes.txt', bytes:enc.encode('Original\r\n') },
  { path:'images/sample.bin', bytes:Uint8Array.of(0,255,42,128) }
];
const zip = Buffer.from(await packZip(fixture).arrayBuffer());
const manifest = { format:'oxce-local-files/v1', files:[{
  path:'notes.txt', size:fixture[0].bytes.length, sha256:await digest(fixture[0].bytes)
}] };
const packed = Buffer.from(await packZip([
  {path:'files/notes.txt', bytes:fixture[0].bytes},
  {path:'manifest.json', bytes:enc.encode(JSON.stringify(manifest))}
]).arrayBuffer());
const target = process.env.BROWSER ?? 'chromium';
const engine = { chromium, firefox, webkit }[target];
if (!engine) throw Error('Unknown browser');
const browser = await engine.launch(process.env.BROWSER_EXECUTABLE ? { executablePath:process.env.BROWSER_EXECUTABLE } : {});
const temp = await mkdtemp(resolve(tmpdir(), 'portable-browser-'));
try {
  const profiles = [{ name:'desktop', options:{} }];
  if (target === 'chromium') profiles.push({ name:'phone', options:devices['Pixel 7'] }, { name:'tablet', options:{ viewport:{ width:820, height:1180 }, hasTouch:true } });
  if (target === 'webkit') profiles.push({ name:'phone', options:devices['iPhone 13'] }, { name:'tablet', options:devices['iPad (gen 7)'] });
  for (const profile of profiles) {
    const context = await browser.newContext({ ...profile.options, acceptDownloads:true });
    const page = await context.newPage(), errors = [], external = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', req => { if (!req.url().startsWith(new URL(url).origin + '/')) external.push(req.url()); });
    page.on('dialog', dialog => dialog.accept());
    await page.goto(url);
    assert.equal(await page.locator('#load-workspace').isVisible(), false);
    assert.equal(await page.locator('#review').isVisible(), false);
    assert.equal(await page.locator('#zip').isVisible(), false);
    await page.locator('#reopen summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#zip').isVisible(), true);
    assert.equal(await page.locator('#bundle').isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator('#zip').setInputFiles({ name:'source.zip', mimeType:'application/zip', buffer:zip });
    await page.getByText('ZIP opened and verified.').waitFor();
    assert.equal(await page.locator('#review').isVisible(), true);
    assert.equal(await page.locator('#apply-workspace').isVisible(), false);
    await page.getByRole('button', { name:'Edit text notes.txt' }).click();
    await page.locator('#editing-text').fill('Edited\n');
    await page.locator('#apply-edit').click();
    await page.getByText('Text edit applied locally.').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'summary');
    assert.equal(await page.getByRole('button', { name:'Edit text images/sample.bin' }).count(), 0);
    const pending = page.waitForEvent('download');
    await page.locator('#save-zip').click();
    const download = await pending, output = resolve(temp, target + '-' + profile.name + '.zip');
    await download.saveAs(output);
    assert.equal(await page.locator('#confirm-save').isVisible(), true);
    assert.equal(await page.locator('#download-name').textContent(), download.suggestedFilename());
    assert.equal(await page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable:true });
      window.dispatchEvent(e); return e.defaultPrevented;
    }), true);
    const result = await unpackZip(new Uint8Array(await readFile(output)));
    await page.locator('#confirm-save').click();
    assert.equal(await page.locator('#confirm-save').isVisible(), false);
    assert.equal(dec.decode(result.find(f => f.path === 'notes.txt').bytes), 'Edited\r\n');
    assert.deepEqual(result.find(f => f.path === 'images/sample.bin').bytes, fixture[1].bytes);
    await page.locator('#zip').setInputFiles({ name:'bad.zip', mimeType:'application/zip', buffer:Buffer.from('bad') });
    await page.getByText('Invalid or multi-volume ZIP', { exact:false }).waitFor();
    await page.locator('#zip').setInputFiles({ name:'packed.zip', mimeType:'application/zip', buffer:packed });
    await page.getByText('ZIP opened and verified.').waitFor();
    await page.getByRole('button', { name:'Edit text notes.txt' }).waitFor();
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    await context.close();
    console.log(target + ' ' + profile.name + ': PASS');
  }
  const folder = resolve(temp, 'source');
  await mkdir(resolve(folder, 'nested'), { recursive:true });
  await writeFile(resolve(folder, 'nested', 'notes.txt'), 'Folder fixture');
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#folder').setInputFiles(folder);
  await page.getByText('Files added.').waitFor();
  await page.getByRole('button', { name:'Edit text nested/notes.txt' }).click();
  assert.equal(await page.locator('#editing-text').inputValue(), 'Folder fixture');
  await context.close();
  console.log(target + ' folder: PASS');
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve)); await rm(temp, { recursive:true, force:true });
}
