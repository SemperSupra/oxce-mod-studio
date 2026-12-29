"""A/B actual stock runtime touch, geometry and cancel study in clean Chromium contexts."""
import asyncio, json, hashlib, subprocess, sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
orientation=sys.argv[1]
variant=sys.argv[2]
root=Path('mobile-stage-evidence')/variant/orientation;root.mkdir(parents=True,exist_ok=True)
size=(390,844) if orientation=='portrait' else (844,390)
seed=Path('fresh6/travel/tactical-opening-retry.sav').read_bytes()
assert hashlib.sha256(seed).hexdigest()=='8a8bbc85d82919f26cdfe2134c48b5b1914ee43b99d26c5a3373534feb666cd1'
async def run():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(args=['--disable-dev-shm-usage'])
  p=await b.new_page(viewport=dict(width=size[0],height=size[1]),device_scale_factor=3,is_mobile=True,has_touch=True)
  errors=[];p.on('crash',lambda _:errors.append('PAGE CRASH'));p.on('pageerror',lambda e: errors.append(str(e)));p.set_default_timeout(90000)
  measurements={}
  async def measure(label):
   dims=await p.evaluate("""()=>({w:innerWidth,h:innerHeight,scrollY:scrollY,scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,visualViewport:visualViewport?.height,canvas:document.querySelector('#canvas')?.getBoundingClientRect()?.toJSON(),intrinsic:[document.querySelector('#canvas').width,document.querySelector('#canvas').height],touchAction:getComputedStyle(document.querySelector('#canvas')).touchAction})""")
   measurements[label]=dims;print(label,dims,flush=True);return dims
  async def capture(label,ocr=False):
   await measure(label+'-before')
   await p.screenshot(path=root/(label+'.png')) # viewport-only, not a rescaled full page
   await measure(label+'-after')
   if ocr:
    await p.locator('#canvas').screenshot(path=root/(label+'-canvas.png'))
    await measure(label+'-after-ocr')
    words=subprocess.run(['tesseract',str(root/(label+'-canvas.png')),'stdout','--psm','11'],capture_output=True,text=True,check=True).stdout.upper()
    print('OCR',label,words,flush=True);(root/(label+'.txt')).write_text(words)
    return words
  try:
   await p.goto(f'http://127.0.0.1:9112/{"seed" if variant=="baseline" else "candidate"}/preview/')
   await capture('cover')
   await p.locator('#library-tools > summary').tap()
   await p.locator('#import-save').set_input_files({'name':'Relay-Mobile-Study.sav','mimeType':'application/octet-stream','buffer':seed})
   await p.locator('#resume-copy').tap()
   await p.locator('#start-runtime').tap()
   await expect(p.locator('#log')).to_contain_text('Loading last saved game',timeout=90000)
   await p.wait_for_timeout(3000)
   await p.locator('#canvas').scroll_into_view_if_needed()
   initial=await measure('tactical-initial')
   await capture('tactical',ocr=True)
   assert not await p.locator('.monitor-scanlines').is_visible()
   async def touch(label,x,y):
    box=(await measure(label+'-pre-tap'))['canvas']
    X=box['x']+box['width']*x/320;Y=box['y']+box['height']*y/200
    print('touch',label,X,Y,flush=True)
    assert 0<=X<size[0] and 0<=Y<size[1], 'control outside viewport'
    await p.touchscreen.tap(X,Y);await p.wait_for_timeout(1800);await measure(label+'-post-tap')
   async def dialog_cycle(cycle):
    await touch(f'abort-{cycle}',256,168)
    words=await capture(f'dialog-{cycle}',ocr=True)
    assert 'CANCEL' in words and ('ABORT' in words or 'READY' in words), 'abort dialog not verified'
    await touch(f'cancel-{cycle}',242,117)
    words=await capture(f'after-cancel-{cycle}',ocr=True)
    assert 'CANCEL' not in words and 'WITHDRAW NOW' not in words,'withdraw dialog remained after cancel'
   for cycle in ((1,) if variant=='baseline' else (1,2)):
    await dialog_cycle(cycle)
   # Use real CDP touch movement rather than synthesized scroll/mouse input.
   # Work inside the tactical map, not the HUD; this is a disposable copy.
   swipe_before=await measure('swipe-before')
   box=swipe_before['canvas'];x=box['x']+box['width']*.50;y=box['y']+box['height']*.57;end=box['y']+box['height']*.12
   assert 0<=x<size[0] and 0<=end<y<size[1]
   cdp=await p.context.new_cdp_session(p)
   async def point(kind,yy=None):
    await cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':([] if yy is None else [{'x':x,'y':yy,'id':1}])})
   await point('touchStart',y)
   for i in range(1,11):
    await point('touchMove',y+(end-y)*i/10);await p.wait_for_timeout(30)
   await point('touchEnd');await cdp.detach();await p.wait_for_timeout(1000)
   swipe_after=await measure('swipe-after')
   if variant=='candidate': await dialog_cycle(3)
   assert not errors,errors
   stage=initial['canvas'];states=[d for k,d in measurements.items() if not k.startswith('cover')]
   drift=max(abs(d['canvas']['y']-stage['y']) for d in states)
   xdrift=max(abs(d['canvas']['x']-stage['x']) for d in states)
   assert all(d['scrollWidth']==d['clientWidth'] for d in states),'horizontal overflow'
   assert all(d['intrinsic']==initial['intrinsic'] for d in states),'engine buffer changed'
   assert all(abs(d['canvas']['width']/d['canvas']['height']-1.6)<.01 for d in states),'aspect mismatch'
   assert initial['intrinsic'][0]>0 and abs(initial['intrinsic'][0]/initial['intrinsic'][1]-1.6)<.01,initial['intrinsic']
   if variant=='candidate':
    assert all(d['canvas']['x']>=-1 and d['canvas']['y']>=-1 and d['canvas']['right']<=size[0]+1 and d['canvas']['bottom']<=size[1]+1 for d in states),'canvas clipped'
    assert drift<=2 and xdrift<=2,(drift,xdrift)
    assert stage['width'] >= (370 if orientation=='portrait' else 530),stage
    baseline=json.loads((root.parent.parent/'baseline'/orientation/'result.json').read_text())
    assert initial['intrinsic']==baseline['intrinsic'],(initial['intrinsic'],baseline['intrinsic'])
    assert initial['touchAction']==baseline['touchAction'],(initial['touchAction'],baseline['touchAction'])
    assert abs(swipe_after['scrollY']-swipe_before['scrollY'])<=2,(swipe_before,swipe_after)
   # Diagnostic only: a full-page screenshot may itself reposition the viewport;
   # record it after completing all primary tap and swipe gates.
   full_before=await measure('full-page-before')
   await p.screenshot(path=root/'full-page-diagnostic.png',full_page=True)
   full_after=await measure('full-page-after')
   (root/'result.json').write_text(json.dumps({'variant':variant,'orientation':orientation,'width':stage['width'],'height':stage['height'],'maxYDrift':drift,'maxXDrift':xdrift,'intrinsic':initial['intrinsic'],'touchAction':initial['touchAction'],'dialogCycles':(1 if variant=='baseline' else 3),'swipeScrollDelta':swipe_after['scrollY']-swipe_before['scrollY'],'fullPageDiagnosticYDelta':full_after['canvas']['y']-full_before['canvas']['y'],'errors':errors},indent=2))
   print('TOUCH_STAGE_PASS',variant,orientation,drift,flush=True)
  finally:
   (root/'measurements.json').write_text(json.dumps(measurements,indent=2));await b.close()
server=ThreadingHTTPServer(('127.0.0.1',9112),SimpleHTTPRequestHandler)
Thread(target=server.serve_forever,daemon=True).start()
try:asyncio.run(run())
finally:server.shutdown()
