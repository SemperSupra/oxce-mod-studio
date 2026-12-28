import asyncio,hashlib,sys,json,base64
from pathlib import Path
from playwright.async_api import async_playwright,expect
root=Path(__file__).parent
fixtures=['travel/tactical-opening-retry.sav','campaign-opening/054-end-turn-4-2.sav','campaign-opening/post-victory-cold.sav']
async def test(browser,i):
 d=root/['Landing','Midmission','Aftermath'][i];d.mkdir(exist_ok=True)
 slot='Relay-0%d-%s.sav'%(i+1,d.name)
 resume='--resume6' in sys.argv
 data=(d/'advance5-1.sav').read_bytes() if resume else (Path('fresh6')/fixtures[i]).read_bytes()
 p=await browser.new_page(viewport={'width':1040,'height':850})
 cdp=await browser.new_browser_cdp_session()
 cdp.on('Target.targetCrashed',lambda e: print('TARGET FAILURE',e))
 await cdp.send('Target.setDiscoverTargets',{'discover':True})
 p.on('crash',lambda _:print('PAGE CRASH'))
 async def watch():
  import glob,time
  while True:
   stats=[]
   for f in glob.glob('/proc/[0-9]*/status'):
    try:
     data=Path(f).read_text()
     if any(x in data.splitlines()[0] for x in ('chromium','chrome','headless_shell')):
      stats.append(int(data.split('VmRSS:')[1].split()[0]))
    except:pass
   print('RSS',time.monotonic(),sum(stats),max(stats+[0]),int(Path('/proc/meminfo').read_text().split('MemAvailable:')[1].split()[0]))
   await asyncio.sleep(1)
 observer=asyncio.create_task(watch())
 p.set_default_timeout(90000)
 p.on('pageerror',lambda e: print(i,'PAGEERROR',str(e)[:200]))
 try:
  await p.goto('http://127.0.0.1:9112/preview/')
  await p.click('#library-tools > summary')
  await p.wait_for_selector('#import-save:enabled',state='attached')
  await p.set_input_files('#import-save',{'name':slot,'mimeType':'application/octet-stream','buffer':data})
  await p.click('#resume-copy');await p.click('#start-runtime')
  await expect(p.locator('#log')).to_contain_text('Loading last saved game',timeout=90000)
  await p.wait_for_timeout(3000)
  async def frame(label):
   await p.locator('#canvas').screenshot(path=d/(label+'.png'));print('FRAME',label,await p.evaluate('performance.memory.usedJSHeapSize'))
  async def move(x,y,click=False):
   box=await p.locator('#canvas').bounding_box()
   await p.mouse.move(box['x']+box['width']*x/320,box['y']+box['height']*y/200)
   if click:
    await p.wait_for_timeout(160);await p.mouse.down();await p.wait_for_timeout(125);await p.mouse.up()
   await p.wait_for_timeout(600)
  await move(212,115)
  if i<2:
   await p.focus('#canvas');await p.keyboard.press('Home',delay=80);await p.wait_for_timeout(600)
  await frame('resume6' if resume else 'entry')
  (d/'engine.log').write_text(await p.text_content('#log'))
  print('SESSION',await p.text_content('#session-detail'))
  assert not await p.locator('.monitor-scanlines').is_visible()
  import yaml
  async def snap(label):
   async def quick():
    return await p.evaluate('''async()=>{const {openIndexedStore}=await import('./workspace/indexeddb.mjs');const s=await openIndexedStore();try{const r=(await s.listSaves(['signal-frontier'])).find(({key})=>key[2]==='_quick_.asav');return r?[r.value.sha256,new Uint8Array(r.value.bytes).toBase64()]:['',[]]}finally{s.close()}}''')
   old=(await quick())[0]
   await p.focus('#canvas');await p.keyboard.press('F5',delay=85)
   for _ in range(10):
    await p.wait_for_timeout(450)
    digest,raw=await quick()
    if digest!=old:
     raw=base64.b64decode(raw);assert hashlib.sha256(raw).hexdigest()==digest
     (d/(label+'.sav')).write_bytes(raw)
     g=list(yaml.load_all(raw,Loader=yaml.CSafeLoader))[1];b=g.get('battleGame',{})
     print('OBS',label,b.get('turn'),b.get('selectedUnit'),[(x['id'],x['health'],x['position']) for x in b.get('units',[])])
     return b
   return None
  turn=6 if resume else 1
  skip=5 if resume else 0
  for index,act in enumerate(json.loads((root/'plan.json').read_text())):
   if skip:
    if act=='end':skip-=1
    continue
   print('input',turn,index,act)
   if act=='Tab':
    await p.keyboard.press('Tab',delay=100);await p.wait_for_timeout(400)
   elif act=='end':
    await frame('before'+str(turn))
    b=await snap('t'+str(turn))
    if not b or b['turn']!=turn:raise ValueError('turn drift')
    await p.keyboard.press('Backspace',delay=110);await p.wait_for_timeout(4500)
    await p.keyboard.press('Enter',delay=110);await p.wait_for_timeout(5000)
    for k in range(5):
     await frame('resolve%d-%d'%(turn,k))
     import subprocess,os
     words=subprocess.run(['tesseract',str(d/('resolve%d-%d.png'%(turn,k))),'stdout','--psm','11'],env=dict(os.environ,OMP_THREAD_LIMIT='1'),capture_output=True,text=True).stdout.upper()
     print('SCREEN',words[:170])
     if 'SECURED' in words or 'RATING' in words or 'STEADY' in words or 'SECUR' in words:words='SECURED';break
     if 'TURN' in words or 'FRONTIER' in words or 'CLICK' in words:
      await p.keyboard.press('Enter',delay=110);await p.wait_for_timeout(3500);continue
     if 'DIED' in words or 'FATAL' in words or 'UNCONSCIOUS' in words:
      await p.keyboard.press('Enter',delay=110);await p.wait_for_timeout(1200);continue
     if turn<9:
      b=await snap('advance%d-%d'%(turn,k))
      if b and b.get('turn')==turn+1:break
     await p.wait_for_timeout(1700)
    if 'SECURED' in words or 'RATING' in words:break
    turn+=1
   else:
    uid,op,x,y=act
    await p.focus('#canvas');await p.keyboard.press('Home',delay=80);await p.wait_for_timeout(400)
    if op=='FIRE':
     for key in ['e','2']:
      await p.keyboard.press(key,delay=115);await p.wait_for_timeout(650)
    await move(x,y,True);await p.wait_for_timeout(3400 if op=='FIRE' else 1900)
    if op=='FIRE':await p.mouse.click(*(await p.evaluate('''()=>{let b=document.querySelector('#canvas').getBoundingClientRect();return [b.x+b.width*.55,b.y+b.height*.48]}''')),button='right',delay=120)
    await move(212,115)
    if index in [4,5,6,7]:
     r=await snap(f'check{index}')
     if not r or r['units'][2]['position']!=[6,16,0] or r['units'][2]['tu']!=63-(index-4)*20:raise ValueError('input drift at first volley')
  await frame('outcome')
  if not ('SECURED' in words or 'RATING' in words):raise ValueError('no resolution')
  await move(35,185,True);await p.wait_for_timeout(2500);await frame('roster')
  await p.keyboard.press('Enter',delay=110);await p.wait_for_timeout(2200)
  await p.wait_for_timeout(3200)
  await expect(p.locator('#save-status')).to_contain_text('Saved in this browser',timeout=18000)
  await p.wait_for_timeout(900)
  rows=await p.evaluate("""async()=>{const {openIndexedStore}=await import('./workspace/indexeddb.mjs');const s=await openIndexedStore();try{return (await s.listSaves(['signal-frontier'])).map(({key,value})=>[key,value.sha256,Array.from(new Uint8Array(value.bytes))])}finally{s.close()}}""")
  report=[]
  for key,sha,raw in rows:
   b=bytes(raw);assert hashlib.sha256(b).hexdigest()==sha
   report.append([key,sha])
   if key[-1]==slot:assert b==data
   if key[-1]=='_autogeo_.asav':(d/'new.sav').write_bytes(b)
  print(i,report)
  (d/'rows.json').write_text(json.dumps(report))
  assert sorted(key[-1] for key,_,_ in rows if key[-1].endswith('sav'))==sorted([slot,slot,'_autobattle_.asav','_quick_.asav','_autogeo_.asav'])
  assert len({key[1] for key,_,_ in rows if key[-1]==slot})==2
 except Exception as e:
  print('PRIMARY ERROR',repr(e)[:480]);print(i,repr(e)[:240],await p.text_content('#status'),(await p.text_content('#log'))[-400:])
  await p.screenshot(path=d/'error.png')
  raise
 finally:observer.cancel();await p.close()
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(args=['--disable-dev-shm-usage'])
  print(b.version)
  results=await asyncio.gather(*(test(b,i) for i in range(1)),return_exceptions=True)
  await b.close()
  if any(results):raise RuntimeError(str(results)[:300])
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
import threading
server=ThreadingHTTPServer(("127.0.0.1",9112),partial(SimpleHTTPRequestHandler,directory="batch/lite"))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:asyncio.run(main())
finally:server.shutdown()
