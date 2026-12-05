#!/usr/bin/env python3
"""Real Chromium regression: failed service-worker installation in one app scope must not invalidate another."""
import hashlib
import json
import pathlib
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

worker_source=pathlib.Path(sys.argv[1]).read_text()
assert hashlib.sha1(("blob "+str(len(worker_source.encode()))+"\0").encode()+worker_source.encode()).hexdigest()=="96c1471baefb4c85a029ee3c8c4c2f867b7e8064"
out=pathlib.Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
chrome=sys.argv[3]
sha=lambda b:hashlib.sha256(b).hexdigest()
compact=lambda o:json.dumps(o,separators=(',',':'),ensure_ascii=False).encode()
page=b'<!doctype html><meta charset="utf-8"><title>Release isolation fixture</title><p id="status">initial</p><p id="result">none</p><button id="load">Load runtime</button><script src="app.js"></script>'
app=b"""
const status=document.querySelector('#status'),result=document.querySelector('#result');
navigator.serviceWorker.register('./sw.js').then(reg=>{
  function show(){if(navigator.serviceWorker.controller)status.textContent='ready';}
  navigator.serviceWorker.addEventListener('controllerchange',show);show();
  function watch(w){if(!w)return;const check=()=>{if(w.state==='redundant'&&!navigator.serviceWorker.controller)status.textContent='rejected';};w.addEventListener('statechange',check);check();}
  watch(reg.installing);reg.addEventListener('updatefound',()=>watch(reg.installing));
}).catch(()=>status.textContent='rejected');
document.querySelector('#load').onclick=async()=>{
  result.textContent='loading';try{const r=await fetch('./engine.wasm');
  if(!r.ok)throw Error('HTTP '+r.status);await WebAssembly.instantiate(await r.arrayBuffer());result.textContent='verified runtime';}
  catch(e){result.textContent='runtime unavailable';}
};
"""
payload=b'\x00asm\x01\x00\x00\x00'
files=[{"url":name,"size":len(data),"sha256":sha(data)} for name,data in [('index.html',page),('app.js',app),('engine.wasm',payload)]]
release=sha(compact(files))
manifest=compact({"format":"oxce-workshop/precache/v1","release":release,"files":files})
original=worker_source.replace('__RELEASE_ID__',release).replace('__BOOT_MANIFEST__','["index.html","app.js"]')
old="const NAME='oxce-progressive-r1-'+RELEASE_ID;"
new="const NAME='oxce-progressive-r2-'+encodeURIComponent(self.registration.scope)+'-'+RELEASE_ID;"
assert original.count(old)==1
fixed=original.replace(old,new)
(out/'scope-key.patch').write_text('-'+old+'\n+'+new+'\n')
results={}
def run(browser,variant,worker):
    requests=[];blocked=[];lock=threading.Lock();offline=threading.Event()
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*a):pass
        def do_GET(self):
            path=urlsplit(self.path).path
            with lock:requests.append(path)
            if offline.is_set():
                with lock:blocked.append(path)
                self.send_error(503);return
            parts=path.strip('/').split('/')
            if parts[0] not in ('a','b'):
                self.send_error(404);return
            scope=parts[0];name=parts[1] if len(parts)>1 else 'index.html'
            data,ctype={
                'index.html':(page,'text/html'),
                'app.js':(app,'text/javascript'),
                'engine.wasm':(payload,'application/wasm'),
                'sw.js':(worker.encode(),'text/javascript'),
                'precache.json':(manifest,'application/json')
            }.get(name,(None,None))
            if data is None:self.send_error(404);return
            # An independently mispublished app in sibling scope fails verification.
            # Allow the initial page to register a worker while only the worker's
            # install fetch of index.html is invalid. Boot app uses intact JS.
            if scope=='b' and name=='index.html' and self.headers.get('Sec-Fetch-Dest')!='document':
                data=page+b'<!-- mismatch -->'
            self.send_response(200);self.send_header('Content-Type',ctype)
            self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store')
            self.end_headers();self.wfile.write(data)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url='http://127.0.0.1:'+str(server.server_port)
    context=browser.new_context()
    record={"status":"FAIL","release":release,"variant":variant}
    try:
        a=context.new_page();a.goto(url+'/a/')
        expect(a.locator('#status')).to_have_text('ready',timeout=20000)
        with lock:assert not any(p.endswith('/engine.wasm') for p in requests)
        a.locator('#load').click();expect(a.locator('#result')).to_have_text('verified runtime')
        record['firstRuntimeInstantiated']=True
        b=context.new_page();b.goto(url+'/b/')
        expect(b.locator('#status')).to_have_text('rejected',timeout=20000)
        record['siblingInstallRejected']=True
        # Inspect actual origin CacheStorage, then prevent ALL server payloads even if
        # Chromium page-level offline emulation misses service-worker network fetches.
        cached=a.evaluate("async () => { const url=new URL('./engine.wasm',location.href); return (await caches.match(url.href))!==undefined; }")
        record['runtimeObjectStillCached']=cached
        assert cached==(variant=='blue'),record
        before=len(requests);offline.set();context.set_offline(True)
        a.locator('#load').click()
        wanted='runtime unavailable' if variant=='red' else 'verified runtime'
        expect(a.locator('#result')).to_have_text(wanted,timeout=10000)
        record['offlineAfterSiblingFailure']=a.locator('#result').inner_text()
        with lock:
            record['offlineNetworkAttempts']=requests[before:]
            record['deniedByServer']=blocked[:]
            assert requests[before:]==blocked
            if variant=='blue':assert len(blocked)==0
        record['offlineSuccessfulNetworkPayloads']=0
        record['status']='PASS'
    except Exception as e:
        record['firstFailure']=repr(e);raise
    finally:
        record['requests']=requests
        results[variant]=record
        (out/'receipt.json').write_text(json.dumps(results,indent=2))
        context.close();server.shutdown();server.server_close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    try:run(browser,'red',original);run(browser,'blue',fixed)
    finally:browser.close()
print(json.dumps(results,indent=2))
