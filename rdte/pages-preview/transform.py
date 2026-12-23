#!/usr/bin/env python3
"""Adapt the exact existing actual-game oracle to a project-page subpath.
Only test server addressing, host selection and extra observations change.
"""
import hashlib
from pathlib import Path
import sys
p=Path(sys.argv[1])
raw=p.read_bytes()
expected = '7f15b124dafa3cca87b4d4e2b11df18a6d43c8a4'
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
open_tools="{const original=page.viewportSize();for(const viewport of [{width:1440,height:1100},{width:390,height:844}]){await page.setViewportSize(viewport);const rail=await page.locator('.tools').evaluate(element=>element.clientWidth);for(const id of ['inspection-tools','project-tools','saved-work']){const width=await page.locator('#'+id+' > summary').evaluate(element=>element.getBoundingClientRect().width);assert.ok(width>=rail*.95,id+' disclosure summary should span the mobile workshop rail')}}await page.setViewportSize(original);for(const id of ['inspection-tools','project-tools','saved-work'])await page.locator('#'+id).evaluate(element=>{element.open=true});}"
ready="await page.goto(url); await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();"
assert s.count(ready)==3
first_ready=s.index(ready)+len(ready)
rest=s[first_ready:]
assert rest.count(ready)==2
s=s[:first_ready]+rest.replace(ready,ready+'\n  '+open_tools)
first_screenshot="await screenshot('01-project');"
assert s.count(first_screenshot)==1
s=s.replace(first_screenshot,first_screenshot+'\n  '+open_tools,1)
one("const browser = await chromium.launch();","const browser = await engineType.launch();")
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
