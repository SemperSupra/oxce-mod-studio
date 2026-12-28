"""Experimental touch viewport smoke on the exact alpha artifact, with disposable native save."""
import asyncio, json, hashlib, subprocess, sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
root=Path('mobile-evidence');root.mkdir(exist_ok=True)
async def run():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(args=['--disable-dev-shm-usage'])
  size=(390,844) if sys.argv[1]=='portrait' else (844,390)
  p=await b.new_page(viewport=dict(width=size[0],height=size[1]),device_scale_factor=3,is_mobile=True,has_touch=True)
  p.on('crash',lambda _:print('PAGE CRASH',flush=True));p.on('pageerror',lambda e: print('PAGE ERROR',e,flush=True))
  p.set_default_timeout(90000)
  async def capture(label):
   await p.screenshot(path=root/(label+'.png'),full_page=True)
   dims=await p.evaluate("""()=>({w:innerWidth,h:innerHeight,scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,canvas:document.querySelector('#canvas')?.getBoundingClientRect()?.toJSON()})""")
   print(label,dims,flush=True);(root/(label+'.json')).write_text(json.dumps(dims))
  try:
   await p.goto('http://127.0.0.1:9112/preview/')
   await capture('cover')
   seed=Path('fresh6/travel/tactical-opening-retry.sav').read_bytes()
   assert hashlib.sha256(seed).hexdigest()=='8a8bbc85d82919f26cdfe2134c48b5b1914ee43b99d26c5a3373534feb666cd1'
   await p.locator('#library-tools > summary').tap()
   await p.locator('#import-save').set_input_files({'name':'Relay-Mobile-Study.sav','mimeType':'application/octet-stream','buffer':seed})
   await p.locator('#resume-copy').tap()
   await p.locator('#start-runtime').tap()
   await expect(p.locator('#log')).to_contain_text('Loading last saved game',timeout=90000)
   await p.wait_for_timeout(3000)
   await p.locator('#canvas').scroll_into_view_if_needed()
   await capture('tactical')
   assert not await p.locator('.monitor-scanlines').is_visible()
   async def touch(x,y):
    box=await p.locator('#canvas').bounding_box()
    X=box['x']+box['width']*x/320;Y=box['y']+box['height']*y/200
    print('touch',X,Y,flush=True)
    assert 0<=X<size[0] and 0<=Y<size[1], 'control outside viewport'
    await p.touchscreen.tap(X,Y);await p.wait_for_timeout(1800)
   await touch(256,168)
   await capture('abort-touch')
   await p.locator('#canvas').screenshot(path=root/'abort-canvas.png')
   words=subprocess.run(['tesseract',str(root/'abort-canvas.png'),'stdout','--psm','11'],capture_output=True,text=True).stdout.upper()
   print('OCR',words,flush=True);(root/'ocr.txt').write_text(words)
   assert 'CANCEL' in words and ('ABORT' in words or 'READY' in words),'abort dialog not verified'
   await touch(242,117)
   await capture('after-cancel')
   print('TOUCH_SMOKE_PASS',flush=True)
  finally:
   await b.close()
server=ThreadingHTTPServer(('127.0.0.1',9112),partial(SimpleHTTPRequestHandler,directory='seed'))
Thread(target=server.serve_forever,daemon=True).start()
try:asyncio.run(run())
finally:server.shutdown()
