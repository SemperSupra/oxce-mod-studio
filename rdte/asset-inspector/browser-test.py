import json,subprocess,hashlib,pathlib,threading,functools,sys,shutil
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent; fixture=pathlib.Path(sys.argv[1]).resolve(); evidence=pathlib.Path(sys.argv[2]).resolve(); evidence.mkdir(parents=True,exist_ok=True)
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
before={str(p.relative_to(fixture)):hashlib.sha256(p.read_bytes()).hexdigest() for p in fixture.rglob('*') if p.is_file()}
checks=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'),headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1360,'height':900},device_scale_factor=1)
    errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{server.server_port}/index.html')
    page.locator('#folder').set_input_files(str(fixture))
    page.wait_for_function("document.querySelector('#count').textContent.includes('90 / 90')")
    checks.append('real folder upload, 90 assets')
    page.locator('#search').fill('SFSURVEY.PCK')
    assert page.locator('#list button').count()==1
    button=page.locator('#list button').first;button.focus();button.press('Enter')
    page.wait_for_function("document.querySelector('#status').textContent.includes('Inspected PCK')")
    checks.append('keyboard asset selection and filtering')
    page.locator('#frame').fill('32');page.locator('#frame').press('Tab')
    page.wait_for_function("(() => { try { return JSON.parse(document.querySelector('#detail').textContent).detail.frame===32; } catch { return false; } })()")
    r=json.loads(page.locator('#detail').inner_text());cli=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['path'],'32','40','32']))
    assert all(r[k]==cli[k] for k in ('path','sourceSha256','engineAuthority','evidenceClass','size','kind')); assert r['detail']['tabSha256']==cli['detail']['tabSha256']; assert r['detail']['opaque']==cli['detail']['opaque']==322
    # verify actual canvas pixel values against independent CLI indices and palette bank
    rgba=page.locator('canvas').evaluate('(c)=>Array.from(c.getContext("2d").getImageData(0,0,c.width,c.height).data)')
    pal=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['palette']['path']]))['detail']['rgb']
    expected=[]
    for i in cli['detail']['pixels']:expected.extend(pal[i*3:i*3+3]+[255] if i else [0,0,0,0])
    assert rgba==expected;checks.append('browser/CLI identity and 1280 actual canvas pixels equal')
    page.locator('#search').fill('UNITS/');page.screenshot(path=str(evidence/'asset-browser-preview.png'))
    page.locator('#frame').fill('9999');page.locator('#frame').press('Tab');page.wait_for_function("document.querySelector('#status').textContent.includes('Frame outside TAB')");assert page.locator('canvas').count()==0;checks.append('invalid frame clears stale preview')
    page.locator('#search').fill('LOFTEMPS');page.locator('#list button').click();page.wait_for_function("document.querySelector('#status').textContent.includes('Inspected LOFT')");assert page.locator('canvas').get_attribute('width')=='16';checks.append('raw LOFT preview')
    page.locator('#search').fill('SAMPLE2.CAT');page.locator('#list button').click();page.wait_for_function("document.querySelector('#status').textContent.includes('Inspected CAT')");assert len(json.loads(page.locator('#detail').inner_text())['detail']['records'])==40;checks.append('40 real CAT records')
    page.locator('#search').fill('gmgeo1.wav');page.locator('#list button').click();page.wait_for_function("document.querySelector('#status').textContent.includes('Inspected WAV')");assert page.locator('audio').count()==1;checks.append('WAV metadata and playback element')
    page.locator('#search').fill('sf-globe-markers.png');page.locator('#list button').click();page.wait_for_function("document.querySelector('#status').textContent.includes('Inspected PNG')");assert page.locator('img').count()==1;checks.append('indexed PNG preview')
    assert not errors, errors; browser.close()
after={str(p.relative_to(fixture)):hashlib.sha256(p.read_bytes()).hexdigest() for p in fixture.rglob('*') if p.is_file()};assert before==after;checks.append('all 90 files byte-identical after browsing')
(evidence/'browser-receipt.json').write_text(json.dumps({'evidenceClass':'ACTUAL_CHROMIUM_READ_ONLY_BROWSER_AND_NODE_CLI','checks':checks,'fixture_sha256':'17b731e2dd60d200e6106c4f651f59c9f442f13e68a4212c6f2cdc677445e864','files_unchanged':len(before),'humanAcceptance':'NOT_RUN','engineAuthority':'NOT_RUN'},indent=2)+'\n')
print(json.dumps(checks,indent=2));server.shutdown()
