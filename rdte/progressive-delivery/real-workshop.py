#!/usr/bin/env python3
"""Compare the actual pinned OXCE package under eager vs progressive acquisition."""
import argparse, hashlib, importlib.util, json, pathlib, threading, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright, expect
p=argparse.ArgumentParser()
p.add_argument('baseline',type=pathlib.Path);p.add_argument('candidate',type=pathlib.Path)
p.add_argument('evidence',type=pathlib.Path);p.add_argument('chrome')
p.add_argument('reference',type=pathlib.Path);p.add_argument('oracle',type=pathlib.Path)
a=p.parse_args()
spec=importlib.util.spec_from_file_location('measured_oracle',a.oracle)
oracle=importlib.util.module_from_spec(spec);spec.loader.exec_module(oracle)
a.evidence.mkdir(parents=True,exist_ok=True)
reference=a.reference.read_bytes()
assert oracle.sha(reference)=='22039f50324a7fc276f14c8dc8c0322434f413b0fd6e522c170bcbca931c4dff'
results={}
def run(browser,site,name):
    lock=threading.Lock(); requests=[]; outage=threading.Event()
    manifest=json.loads((site/'precache.json').read_text())
    sizes={f['url']:f['size'] for f in manifest['files']}
    build=json.loads((site/'content/game-build.json').read_text())
    source=json.loads((site/'content/source-snapshot.json').read_text())
    stage={'content/'+x['url'] for x in build['files']} - {'content/'+x['url'] for x in source['files']}
    stage.discard('content/'+build['pipelineReceipt']['url'])
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(site),**kwargs)
        def log_message(self,*args): pass
        def do_GET(self):
            if outage.is_set():
                self.send_response(503);self.send_header('Content-Length','0');self.end_headers();return
            super().do_GET()
        def end_headers(self):
            self.send_header('Cache-Control','no-store');super().end_headers()
        def copyfile(self,source,out):
            n=0
            try:
                while data:=source.read(65536):
                    out.write(data);n+=len(data)
            except (BrokenPipeError,ConnectionResetError): pass
            finally:
                path=unquote(urlsplit(self.path).path).lstrip('/') or 'index.html'
                with lock: requests.append({'path':path,'bytes':n})
    srv=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    context=browser.new_context(viewport={'width':1440,'height':960})
    page=context.new_page();errors=[];console=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m: console.append(m.text))
    report={'status':'FAIL','scope':'ACTUAL_STOCK_WASM_DIAGNOSTIC_WORKSHOP','release':manifest['release']}
    def snap():
        with lock:return list(requests)
    def summary(rows):
        return {'requests':len(rows),'bodyBytes':sum(r['bytes'] for r in rows),
                'engineRequests':sum(r['path'].startswith('engines/') for r in rows),
                'deferredStageRequests':sum(r['path'] in stage for r in rows)}
    try:
        url='http://127.0.0.1:'+str(srv.server_address[1])+'/'
        start=time.monotonic()
        page.goto(url,wait_until='load')
        expect(page.locator('#project-name')).to_have_text('Signal Frontier',timeout=90000)
        expect(page.locator('#offline-state')).to_have_text('Offline ready' if name=='eager' else 'Launcher cached · prepare a game for offline use',timeout=180000)
        report['bootSeconds']=time.monotonic()-start
        cold=snap();report['boot']=summary(cold)
        assert page.locator('#prepare-stock').is_disabled()
        if name=='progressive':
            assert report['boot']['engineRequests']==0,report
            assert report['boot']['deferredStageRequests']==0,report
            # Actual network-offline refusal of an uninstalled runtime, then recovery.
            # CDP offline emulation is not sufficient evidence for service-worker traffic.
            # Independently deny every network response at the origin.
            outage.set()
            page.locator('#allow-diagnostic').check()
            page.locator('#prepare-stock').click()
            expect(page.locator('#error')).to_be_visible(timeout=60000)
            assert not page.locator('#start-runtime').is_visible()
            outage.clear()
            report['coldOriginOutageRefused']=True
            assert snap()==cold,'Cold failed prepare received HTTP body bytes'
        page.locator('#allow-diagnostic').check()
        start=time.monotonic()
        page.locator('#prepare-stock').click(timeout=60000)
        page.locator('#start-runtime').wait_for(state='visible',timeout=180000)
        report['prepareSeconds']=time.monotonic()-start
        prepared=snap();report['prepare']=summary(prepared[len(cold):])
        page.locator('#start-runtime').click()
        canvas=page.locator('#canvas');canvas.wait_for(state='visible',timeout=30000)
        menu=oracle.until_frame(canvas,oracle.menu_signature)
        (a.evidence/(name+'-menu.png')).write_bytes(menu)
        box=canvas.bounding_box()
        page.mouse.click(box['x']+box['width']*419/640,box['y']+box['height']*256/400)
        after=oracle.until_frame(canvas,lambda x: oracle.frame_difference(menu,x)>0.12 and not oracle.menu_signature(x) and oracle.frame_difference(reference,x)<0.18,timeout=30)
        (a.evidence/(name+'-options.png')).write_bytes(after)
        page.screenshot(path=str(a.evidence/(name+'-workshop.png')))
        report['optionsDifference']=oracle.frame_difference(reference,after)
        assert not errors,errors
        before_offline=snap()
        outage.set()
        context.set_offline(True)
        offline=context.new_page()
        offline.goto(url,wait_until='load')
        expect(offline.locator('#project-name')).to_have_text('Signal Frontier',timeout=60000)
        offline.locator('#allow-diagnostic').check()
        offline.locator('#prepare-stock').click(timeout=60000)
        offline.locator('#start-runtime').wait_for(state='visible',timeout=120000)
        offline.locator('#start-runtime').click()
        off=oracle.until_frame(offline.locator('#canvas'),oracle.menu_signature)
        (a.evidence/(name+'-offline.png')).write_bytes(off)
        report.update({'originOutageEnforced':True,'onlineMenuSha256':oracle.sha(menu),'offlineMenuSha256':oracle.sha(off),
          'offline':summary(snap()[len(before_offline):]),'status':'PASS'})
        assert oracle.sha(menu)==oracle.sha(off)
        assert report['offline']['bodyBytes']==0
    except Exception as e:
        report['status']='FAIL';report['firstFailure']=repr(e)
        try: page.screenshot(path=str(a.evidence/(name+'-failure.png')))
        except Exception: pass
        raise
    finally:
        report['pageErrors']=errors;report['console']=console;report['requests']=snap()
        results[name]=report
        (a.evidence/'comparison.json').write_text(json.dumps(results,indent=2))
        print(json.dumps({name:{k:v for k,v in report.items() if k not in ('requests','console')}},indent=2),flush=True)
        context.close();srv.shutdown();srv.server_close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=a.chrome,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    try:
        run(browser,a.baseline,'eager');run(browser,a.candidate,'progressive')
        b=results['eager'];c=results['progressive']
        assert b['onlineMenuSha256']==c['onlineMenuSha256']
        assert c['boot']['bodyBytes']<b['boot']['bodyBytes']
        print(json.dumps({k:{n:v[n] for n in ('status','boot','prepare','offline','bootSeconds','prepareSeconds','optionsDifference')} for k,v in results.items()},indent=2))
    finally: browser.close()
