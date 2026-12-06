#!/usr/bin/env python3
"""Real Chromium CacheStorage lifecycle on exact R4 stock/ModLab Cabin bytes.

This is a test workcell, not a production updater. It covers two tabs with
one scope, failed sibling-scope install, worker restart, index/object eviction,
corruption refusal, online repair and offline recovery without weakening the
immutable release. Does not claim concurrent gameplay, quota or RAM metrics.
"""
import hashlib
import json
import pathlib
import sys
import threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import unquote,urlsplit
from playwright.sync_api import sync_playwright,expect

root,out,chrome=map(str,sys.argv[1:])
root=pathlib.Path(root);out=pathlib.Path(out);out.mkdir(parents=True,exist_ok=True)
manifest=json.loads((root/'precache.json').read_text())
assert manifest['format']=='oxce-workshop/precache/v1'
sha=lambda b:hashlib.sha256(b).hexdigest()
assert sha(json.dumps(manifest['files'],ensure_ascii=False,separators=(',',':')).encode())==manifest['release']
items={f['url']:f for f in manifest['files']}
assert len(items)==1871
runtime=items['engines/stock/openxcom.wasm']
assert runtime['size']==18501719
assert 'mediaType' in runtime
requests=[]
mode={'sibling_corrupt':False,'deny_a':False}
class Server(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        raw=urlsplit(self.path).path
        parts=raw.lstrip('/').split('/',1)
        if len(parts)!=2 or parts[0] not in ('a','b'):
            self.send_error(404);return
        scope=parts[0];name=unquote(parts[1]) or 'index.html'
        if scope=='a' and mode['deny_a']:
            self.send_response(503);self.send_header('Content-Length','0')
            self.send_header('Cache-Control','no-store');self.end_headers()
            requests.append({'scope':scope,'path':name,'bytes':0,'status':503,'corruptSibling':False})
            return
        p=root/name
        f=items.get(name)
        if name not in ('sw.js','precache.json') and f is None:
            self.send_error(404);return
        if not p.is_file():
            self.send_error(404);return
        data=p.read_bytes()
        tampered=(scope=='b' and name=='app.mjs' and
            mode['sibling_corrupt'] and self.headers.get('Sec-Fetch-Dest','')!='script')
        if tampered:data+=b'\n// deliberate sibling install failure\n'
        if f and not tampered:assert len(data)==f['size'] and sha(data)==f['sha256']
        kind=(f.get('mediaType') if f else ('text/javascript' if name=='sw.js' else 'application/json'))
        self.send_response(200)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        try:self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):pass
        requests.append({'scope':scope,'path':name,'bytes':len(data),'corruptSibling':tampered})
origin=ThreadingHTTPServer(('127.0.0.1',0),Server)
threading.Thread(target=origin.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(origin.server_port)
report={'scope':'ACTUAL_CEDAR_R4_BROWSER_LIFECYCLE_CUSTODY',
  'status':'FAIL','release':manifest['release'],'cases':[],'noUpdateActivation':True,
  'productionUpdater':'NOT_IMPLEMENTED','quotaPressure':'NOT_RUN',
  'peakMemory':'NOT_MEASURED','concurrentGameSessions':'NOT_RUN'}
def retain(): (out/'lifecycle.json').write_text(json.dumps({**report,'requests':requests},indent=2)+'\n')
def case(name,fn,required=True):
    item={'case':name,'status':'FAIL'};report['cases'].append(item)
    try: fn(item);item['status']='PASS'
    except Exception as e:
        item['firstFailure']=repr(e)
        if required:retain();raise
    retain()
def state(page):
    return page.evaluate("""async () => {
      const keys=await caches.keys();
      const names=keys.filter(k=>k.startsWith('oxce-cdre-digest-r4-'));
      const stores=[];
      for(const name of names){
        const cache=await caches.open(name),entries=await cache.keys();
        stores.push({name,objects:entries.filter(e=>e.url.includes('/__objects__/')).length,
          control:entries.filter(e=>e.url.endsWith('/__r1_manifest__')).length,
          unexpected:entries.filter(e=>!e.url.includes('/__objects__/')&&!e.url.endsWith('/__r1_manifest__')).length});
      }
      return {names,stores,controlled:!!navigator.serviceWorker.controller};
    }""")
def access(page,path,expect_ok=True):
    result=page.evaluate("""async path=>{
      try{const r=await fetch(path,{cache:'no-store'});return {ok:r.ok,status:r.status,
       bytes:(await r.arrayBuffer()).byteLength};}catch(e){return {ok:false,error:String(e)}}
    }""",path)
    assert result['ok']==expect_ok,result
    return result
def delete_cached(page,target):
    return page.evaluate("""async target=>{
      for(const key of await caches.keys()){
       const cache=await caches.open(key);
       if(await cache.match(target)){await cache.delete(target);return true;}
      }return false;
    }""",target)
def tamper_cached(page,target):
    return page.evaluate("""async target=>{
      for(const key of await caches.keys()){
        const cache=await caches.open(key),old=await cache.match(target);
        if(!old)continue;
        const bytes=new Uint8Array(await old.arrayBuffer());
        if(!bytes.length)throw Error('Empty test object');
        bytes[0]^=1;await cache.put(target,new Response(bytes));
        return bytes.length;
      }return 0;
    }""",target)
def stop_worker(context,page):
    cdp=context.new_cdp_session(page)
    cdp.send('ServiceWorker.enable')
    cdp.send('ServiceWorker.stopAllWorkers')
    cdp.detach()

def await_launcher(page,address):
    page.goto(address,wait_until='load')
    expect(page.locator('#project-name')).to_have_text('Signal Frontier',timeout=90000)
    # Playwright.wait_for_function internally invokes eval, which the actual
    # application CSP forbids. Direct DevTools evaluations respect product CSP.
    for _ in range(240):
        if page.evaluate("() => navigator.serviceWorker.controller?.state === 'activated'"):break
        page.wait_for_timeout(250)
    else:raise AssertionError('Service worker never activated')
    expect(page.locator('#offline-state')).to_contain_text('Launcher cached',timeout=90000)

try:
 with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    report['browser']=browser.version
    context=browser.new_context(viewport={'width':1366,'height':900})
    p=context.new_page()
    def bootstrap(row):
        await_launcher(p,url+'/a/')
        value=state(p)
        assert value['controlled'] and len(value['names'])==1,value
        store=value['stores'][0];assert store['objects']>0 and store['control']==1 and store['unexpected']==0
        row.update(bootObjects=store['objects'],cacheName=store['name'])
        p.screenshot(path=str(out/'real-launcher.png'))
    case('real-r4-bootstrap-and-digest-keys',bootstrap)
    q=context.new_page()
    def sibling(row):
        mode['sibling_corrupt']=True
        q.goto(url+'/b/',wait_until='load')
        # A successfully initialized sibling script registers a worker; its
        # deliberately altered install object must not be admitted.
        q.wait_for_timeout(2000)
        b=q.evaluate("""async()=>{const r=await navigator.serviceWorker.getRegistration();
          return {active:!!r?.active,controller:!!navigator.serviceWorker.controller};}""")
        assert not b['active'] and not b['controller'],b
        assert any(r['corruptSibling'] for r in requests),'No sibling install failure exercised'
        before=state(p)
        assert before['names']==[report['cases'][0]['cacheName']],before
        assert before['stores'][0]['objects']>0 and before['stores'][0]['control']==1
        row.update(sibling=b,corruptInstallRequests=sum(r['corruptSibling'] for r in requests))
    case('failed-sibling-scope-cannot-invalidate-first-cabin',sibling)
    p2=context.new_page()
    def two_tabs(row):
        await_launcher(p2,url+'/a/')
        a=state(p);b=state(p2)
        assert a['names']==b['names'] and a['controlled'] and b['controlled']
        row.update(twoControlledTabs=True,sharedCacheName=a['names'][0])
    case('two-active-browser-tabs-share-one-release',two_tabs)
    def restart(row):
        cdp=context.new_cdp_session(p)
        cdp.send('ServiceWorker.enable');cdp.send('ServiceWorker.stopAllWorkers')
        cdp.detach()
        await_launcher(p,url+'/a/')
        b=state(p);assert b['stores'][0]['objects']>0 and b['controlled']
        row.update(reopenedAfterWorkerStop=True,cache=b['stores'][0]['name'])
    case('worker-stop-and-restart-preserves-release',restart)
    def metadata(row):
        key=url+'/a/__r1_manifest__'
        # Prevent another controlled tab from refetching the metadata between
        # eviction and the offline fault. Verify custody after deletion.
        observed=[]
        cdp=context.new_cdp_session(p);cdp.send('Network.enable')
        cdp.on('Network.responseReceived',lambda e: observed.append({
            'url':e.get('response',{}).get('url'),
            'worker':e.get('response',{}).get('fromServiceWorker'),
            'diskCache':e.get('response',{}).get('fromDiskCache'),
            'status':e.get('response',{}).get('status')}))
        mode['deny_a']=True
        context.set_offline(True)
        try:
            stop_worker(context,p)
            assert delete_cached(p,key)
            assert state(p)['stores'][0]['control']==0
            stop_worker(context,p)
            denied=access(p,'./app.mjs',False)
            assert not denied.get('ok',False)
        finally:
            row['networkResponses']=observed
            row['origin503']=sum(x.get('scope')=='a' and x.get('status')==503 for x in requests)
            context.set_offline(False);mode['deny_a']=False;cdp.detach()
        restored=access(p,'./app.mjs')
        assert restored['bytes']==items['app.mjs']['size']
        fresh=state(p);assert fresh['stores'][0]['control']==1
        row.update(offlineRefused=True,onlineRecovered=True)
    case('metadata-eviction-offline-refusal-online-repair',metadata,required=False)
    def object_case(row):
        key=url+'/a/__objects__/'+items['app.mjs']['sha256']
        mode['deny_a']=True
        context.set_offline(True)
        try:
            stop_worker(context,p)
            assert tamper_cached(p,key)==items['app.mjs']['size']
            stop_worker(context,p)
            denied=access(p,'./app.mjs',False)
        finally:context.set_offline(False);mode['deny_a']=False
        assert not denied.get('ok',False)
        recovered=access(p,'./app.mjs')
        assert recovered['bytes']==items['app.mjs']['size']
        row.update(offlineTamperRefused=True,onlineReverified=True)
    case('corrupt-verified-object-refused-then-restored',object_case,required=False)
    def offline(row):
        before=len(requests)
        context.set_offline(True)
        try:
            await_launcher(p,url+'/a/')
            await_launcher(p2,url+'/a/')
            x=access(p,'./app.mjs')
            assert x['bytes']==items['app.mjs']['size']
        finally:context.set_offline(False)
        assert len(requests)==before,'Offline reboot unexpectedly used the origin'
        row.update(bothTabsOffline=True,zeroOriginRequests=True)
    case('both-tabs-offline-reopen-without-origin',offline)
    report['status']='PASS' if all(item['status']=='PASS' for item in report['cases']) else 'FAIL'
    context.close();browser.close()
    assert report['status']=='PASS','One or more lifecycle controls remain unqualified; see retained evidence'
finally:
 retain()
 origin.shutdown();origin.server_close()
print(json.dumps({**report,'requests':{'count':len(requests),'siblingCorrupt':sum(r['corruptSibling'] for r in requests)}},indent=2))
