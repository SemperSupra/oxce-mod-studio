#!/usr/bin/env python3
"""Adapt the exact existing actual-game oracle to a project-page subpath.
Only test server addressing, host selection and extra observations change.
"""
import hashlib
from pathlib import Path
import sys
p=Path(sys.argv[1])
raw=p.read_bytes()
assert hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()=='06840d26c2cd459696d061213323aa1828b9f54d'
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
p.with_name('browser-pages-path-generated.mjs').write_text(s)
