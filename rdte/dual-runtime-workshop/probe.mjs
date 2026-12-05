/* Actual shared campaign across compiled stock OXCE and ModLab in the same PWA. */
import { chromium, expect } from 'playwright/test';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { parseAllDocuments } from 'yaml';

for (const name of ['PWA_DIRECTORY','EVIDENCE_DIR','RUNTIME_HOST_DIRECTORY']) assert.ok(process.env[name], name);
const root = resolve(process.env.PWA_DIRECTORY), evidence = resolve(process.env.EVIDENCE_DIR);
const host = resolve(process.env.RUNTIME_HOST_DIRECTORY);
const { inspectCompileTrace } = await import(pathToFileURL(resolve(host, 'runtime-host.mjs')));
const { installAudioCapture, saveCapturedAudio } = await import(pathToFileURL(resolve(host, 'test/audio-capture.mjs')));
await mkdir(evidence, { recursive: true });
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json' };
const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost'), name = decodeURIComponent(url.pathname).replace(/^\//,'') || 'index.html';
    const path = resolve(root,name);
    if (!path.startsWith(root+sep) || !(await stat(path)).isFile()) throw new Error('not a file');
    res.writeHead(200,{'Content-Type':mime[extname(path)] ?? 'application/octet-stream','Cache-Control':'no-cache'});
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(ok => server.listen(0,'127.0.0.1',ok));
const url = 'http://127.0.0.1:'+server.address().port+'/';
const browser = await chromium.launch();
const context = await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});
const errors = [], result = {scope:'REAL_DUAL_WASM_WORKSHOP',sourceGate:'BLOCKED',completeGame:'NOT_QUALIFIED',
  humanListening:'NOT_RUN',runs:[],result:'FAIL'};
const release = JSON.parse(await readFile(resolve(root,'release.json'),'utf8'));
assert.deepEqual(release.engines.map(e=>e.id).sort(),['modlab','stock']);
let page;
const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
function game(bytes) {
  const docs = parseAllDocuments(bytes.toString());
  for(const doc of docs) assert.equal(doc.errors.length,0);
  const found=docs.map(d=>d.toJSON()).filter(d=>d && Array.isArray(d.bases));
  assert.equal(found.length,1); return found[0];
}
function sameCampaign(a,b) { assert.deepEqual(b.bases,a.bases); assert.deepEqual(b.funds,a.funds); }
async function openPage(audio=false) {
  page=await context.newPage(); page.on('pageerror',e=>errors.push(String(e)));
  if(audio) await installAudioCapture(page);
  await page.goto(url); await expect(page.locator('#project-name')).toHaveText('Signal Frontier',{timeout:60000});
  if(audio) await page.evaluate(()=>{__pcm.enabled=true});
  await page.locator('#allow-diagnostic').check();
}
async function shot(name) { await page.screenshot({path:resolve(evidence,name+'.png'),fullPage:true}); }
async function click(x,y) {
  const box=await page.locator('#canvas').boundingBox(); assert.ok(box?.width && box?.height);
  await page.mouse.click(box.x+x*box.width/640,box.y+y*box.height/400);
  await page.waitForTimeout(1000);
}
async function prepare(mode) {
  await page.locator(mode==='play'?'#prepare-stock':mode==='debug'?'#prepare-debug':'#prepare-validate').click();
  await page.locator('#start-runtime').waitFor({state:'visible',timeout:120000});
  await page.locator('#start-runtime').click();
  if(mode==='validate') {
    await expect(page.locator('#status')).toContainText('Validation complete.',{timeout:90000});
  } else {
    await expect(page.locator('#log')).toContainText('OpenXcom started successfully!',{timeout:90000});
    await page.waitForTimeout(1500);
  }
}
async function download(selector,name,extension) {
  const pending=page.waitForEvent('download'); await page.locator(selector).click();
  const file=await pending, destination=resolve(evidence,name+extension);
  if(extension==='.asav') assert.equal(file.suggestedFilename(),'_quick_.asav');
  await file.saveAs(destination); return readFile(destination);
}
async function save(name) {
  await page.locator('#canvas').focus(); await page.keyboard.press('F5'); await page.waitForTimeout(2500);
  // A no-op quick save may preserve the exact bytes; the actual exported native
  // save and next-page hash readback, not a notification, are the oracle.
  const bytes=await download('#export-saves',name,'.asav'); return {bytes,sha256:sha(bytes),game:game(bytes)};
}
async function diagnostics(name) {
  await page.locator('.diagnostics').evaluate(e=>{e.open=true});
  return JSON.parse((await download('#export-diagnostics',name,'.json')).toString());
}
async function quit() {
  await page.locator('#canvas').focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await click(256,210); await click(126,300); await click(420,312);
  await expect(page.locator('#status')).toContainText('Session ended.',{timeout:30000});
}
function checkReceipt(receipt,variant,mode) {
  assert.equal(receipt.receipt.engine.variant,variant);
  assert.equal(receipt.receipt.mode,mode);
  assert.equal(receipt.receipt.source.commit,'d9f00356aa0e1e18935ca246ac3aa05babf3206b');
  assert.equal(receipt.receipt.archiveSha256,'ee79622513430605c5d4ee7575d60caf6300877eee43f7d2e93ff4ad67a4dd32');
}
function checkTrace(d,mode) {
  assert.ok(d.trace); const trace=inspectCompileTrace(new TextEncoder().encode(d.trace),d.receipt.runId,mode);
  assert.equal(trace.completeLoaderTrace,true); return trace;
}
async function loadExisting() {
  await click(220,256); await click(200,92); await page.waitForTimeout(1500);
}
try {
  await openPage(true); await prepare('play'); await shot('01-stock-menu');
  await click(220,200); await click(320,82); await click(238,344);
  await click(320,205); await page.keyboard.type('Shared Base',{delay:50}); await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const stock=await save('02-stock-native-save');
  assert.equal(stock.game.bases[0].name,'Shared Base'); assert.equal(stock.game.bases[0].facilities.length,5);
  assert.equal(stock.game.bases[0].soldiers.length,4); assert.deepEqual(stock.game.funds,[1951980]);
  const stockAudio=await saveCapturedAudio(page,resolve(evidence,'03-stock-audio.wav'));
  assert.ok(stockAudio.nonzero); await shot('04-stock-geoscape');
  await quit(); const stockExit=await diagnostics('05-stock-exit'); checkReceipt(stockExit,'stock','play');
  assert.equal(stockExit.exitCode,0); assert.equal(stockExit.error,null);
  result.runs.push({mode:'stock',saveSha256:stock.sha256,audio:stockAudio,naturalExit:0});
  await page.close();

  // An independently opened page must see the exact persisted stock save.
  await openPage(true); const beforeDebug=await download('#export-saves','06-stock-persisted','.asav');
  assert.equal(sha(beforeDebug),stock.sha256);
  await prepare('debug'); await loadExisting(); await shot('07-modlab-geoscape');
  const debug=await save('08-modlab-native-save'); sameCampaign(stock.game,debug.game);
  const debugAudio=await saveCapturedAudio(page,resolve(evidence,'09-modlab-audio.wav')); assert.ok(debugAudio.nonzero);
  await quit(); const debugExit=await diagnostics('10-modlab-exit'); checkReceipt(debugExit,'modlab','debug');
  assert.equal(debugExit.exitCode,0); assert.equal(debugExit.error,null);
  const debugTrace=checkTrace(debugExit,'debug');
  result.runs.push({mode:'modlab-debug',saveSha256:debug.sha256,trace:debugTrace,audio:debugAudio,naturalExit:0});
  await page.close();

  await openPage(); const beforeValidate=await download('#export-saves','11-modlab-persisted','.asav');
  assert.equal(sha(beforeValidate),debug.sha256);
  await prepare('validate'); const validation=await diagnostics('12-validation'); checkReceipt(validation,'modlab','validate');
  assert.equal(validation.exitCode,0); assert.equal(validation.error,null);
  const validationTrace=checkTrace(validation,'validate');
  const afterValidate=await download('#export-saves','13-validation-save-unchanged','.asav');
  assert.equal(sha(afterValidate),debug.sha256);
  result.runs.push({mode:'modlab-validate',trace:validationTrace,saveUnchanged:true,exitCode:0});
  await page.close();

  await openPage(); await prepare('play'); await loadExisting(); await shot('14-stock-restored');
  const restored=await save('15-stock-restored-native-save'); sameCampaign(debug.game,restored.game);
  await quit(); const final=await diagnostics('16-stock-restored-exit'); checkReceipt(final,'stock','play');
  assert.equal(final.exitCode,0); assert.equal(final.error,null); assert.deepEqual(errors,[]);
  result.runs.push({mode:'stock-restore',saveSha256:restored.sha256,naturalExit:0});
  result.sameCampaign=true; result.result='PASS';
} catch(error) {
  result.error=String(error); process.exitCode=1;
  if(page && !page.isClosed()) { await shot('first-failure').catch(()=>{}); result.visibleError=await page.locator('#error').textContent().catch(()=>null); }
} finally {
  result.pageErrors=errors;
  await writeFile(resolve(evidence,'dual-runtime-receipt.json'),JSON.stringify(result,null,2)+'\n');
  await browser.close(); await new Promise(ok=>server.close(ok));
}
