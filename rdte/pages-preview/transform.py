#!/usr/bin/env python3
"""Adapt the exact existing actual-game oracle to a project-page subpath.
Only test server addressing, host selection and extra observations change.
"""
import hashlib
from pathlib import Path
import sys
p=Path(sys.argv[1])
raw=p.read_bytes()
expected = '62adfb667e291a582476eebee67db3a3ba449b22'
actual = hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
if actual != expected:
    raise SystemExit(f'Oracle input blob mismatch: expected {expected}, observed {actual}')
s=raw.decode()
def one(a,b):
    global s
    assert s.count(a)==1,a
    s=s.replace(a,b)
one("import { chromium, expect }", "import { chromium, firefox, webkit, expect }")
one("const server = createServer", """const prefix=process.env.PWA_PATH_PREFIX??'/';
assert.ok(['/', '/oxce-mod-studio/preview/'].includes(prefix));
const browserName=process.env.PWA_BROWSER??'chromium';
const engineType={chromium,firefox,webkit}[browserName];
assert.ok(engineType,'unsupported test browser');
const server = createServer""")
one("const name = decodeURIComponent(url.pathname).replace(/^\\//, '') || 'index.html';",
    """if(!url.pathname.startsWith(prefix))throw Error('outside test publication path');
    const name=decodeURIComponent(url.pathname.slice(prefix.length))||'index.html';""")
one("const url = \x60http://127.0.0.1:\x24{server.address().port}/\x60;",
    "const url = \x60http://127.0.0.1:\x24{server.address().port}\x24{prefix}\x60;")
one("const browser = await chromium.launch();","const browser = await engineType.launch();")
start_wait = "  await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });"
start_index = s.find(start_wait)
if start_index < 0:
    raise SystemExit('actual-game start gate missing from pinned browser oracle')
start_diagnostic = """  try {
    await page.locator('#start-runtime').waitFor({ state: 'visible', timeout: 90000 });
  } catch (error) {
    const appState = await page.evaluate(() => Object.fromEntries(
      ['status', 'error', 'load-phase', 'log'].map(id => [id, document.getElementById(id)?.textContent?.slice(-4000) ?? null])
    )).catch(readError => ({ readError: String(readError) }));
    throw new Error(`Runtime start gate remained hidden: ${JSON.stringify(appState)}\\n${error?.stack ?? String(error)}`);
  }"""
s = s[:start_index] + start_diagnostic + s[start_index + len(start_wait):]
one("let page;", """observations.browser=browserName;observations.browserVersion=browser.version();
observations.publicationPath=prefix;
const outside=[],localBlobs=[];
context.on('request',req=>{
  const u=new URL(req.url());
  // Blob URLs have the same origin, but do not perform HTTP publication-path requests.
  if(u.protocol==='blob:'){localBlobs.push(u.href);return;}
  if(['http:','https:'].includes(u.protocol)&&u.origin===new URL(url).origin&&!u.pathname.startsWith(prefix))outside.push(u.pathname);
});
let page;""")
one("  await expect(page.locator('#offline-state')).toHaveText('Offline ready', { timeout: 90000 });\n  observations.offlineCacheReady = true;", "  await expect(page.locator('#offline-state')).toContainText('App shell ready', { timeout: 90000 });\n  // Both variants are explicitly requested because the offline replay exercises both.\n  for (const engine of ['stock', 'modlab']) {\n    await page.locator('#offline-engine').selectOption(engine);\n    await page.locator('#offline-pack').click();\n    await expect(page.locator('#pack-status')).toContainText('saved for offline use', { timeout: 180000 });\n  }\n  observations.offlineCacheReady = true;\n  await page.locator('.diagnostics').evaluate(element => { element.open = true; });\n  const timingWait = page.waitForEvent('download');\n  await page.locator('#export-performance').click();\n  const timingDownload = await timingWait, timingPath = `${evidence}/host-loading-timings.json`;\n  await timingDownload.saveAs(timingPath);\n  const timings = JSON.parse(await readFile(timingPath, 'utf8'));\n  assert.equal(timings.format, 'oxce-host-performance/v1');\n  assert(timings.phases.some(p => p.name === 'source-snapshot' && p.outcome === 'ok'));\n  assert(timings.phases.some(p => p.name === 'game-build' && p.outcome === 'ok'));\n  observations.loadingTimings = timings;")
one("observations.offlineCacheReady = true;", """observations.offlineCacheReady = true;
  observations.workerScope=await page.evaluate(async()=> (await navigator.serviceWorker.getRegistration()).scope);
  assert.equal(observations.workerScope,url);""")
one("assert.deepEqual(errors, []); observations.result = 'PASS';",
    "assert.deepEqual(outside,[]); assert.deepEqual(errors, []); observations.result = 'PASS';")
one("observations.pageErrors = errors;", """observations.pageErrors = errors; observations.outsideScopeRequests=outside;
  observations.localBlobDownloads=localBlobs;
  if(page&&!page.isClosed())observations.audioTapDiagnostic=await page.evaluate(()=>({
    analyser:globalThis.__sound??null,
    capture:globalThis.__pcm?{sampleRate:__pcm.sampleRate,frames:__pcm.frames,enabled:__pcm.enabled,chunks:__pcm.chunks.length}:null,
    documentState:document.visibilityState
  })).catch(error=>({observationError:String(error)}));""")
p.with_name('browser-pages-path-generated.mjs').write_text(s, encoding='utf-8')
