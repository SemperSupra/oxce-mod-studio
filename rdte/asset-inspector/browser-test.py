import json,subprocess,hashlib,pathlib,threading,functools,sys,shutil
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright,expect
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
    expect(page.locator("#count")).to_contain_text("95 / 95",timeout=15000)
    checks.append('real folder upload, 95 assets')
    page.locator('#search').fill('SFSURVEY.PCK')
    assert page.locator('#list button').count()==1
    button=page.locator('#list button').first;button.focus();button.press('Enter')
    expect(page.locator("#status")).to_contain_text("Inspected PCK",timeout=15000)
    checks.append('keyboard asset selection and filtering')
    page.locator('#frame').fill('32');page.locator('#frame').press('Tab')
    expect(page.locator("#detail")).to_contain_text('"frame": 32,',timeout=15000)
    r=json.loads(page.locator('#detail').inner_text());cli=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['path'],'32','40','32']))
    assert all(r[k]==cli[k] for k in ('path','sourceSha256','engineAuthority','evidenceClass','size','kind')); assert r['detail']['tabSha256']==cli['detail']['tabSha256']; assert r['detail']['opaque']==cli['detail']['opaque']==322
    # verify actual canvas pixel values against independent CLI indices and palette bank
    rgba=page.locator('canvas').evaluate('(c)=>Array.from(c.getContext("2d").getImageData(0,0,c.width,c.height).data)')
    pal=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['palette']['path']]))['detail']['rgb']
    expected=[]
    for i in cli['detail']['pixels']:expected.extend(pal[i*3:i*3+3]+[255] if i else [0,0,0,0])
    assert rgba==expected;checks.append('browser/CLI identity and 1280 actual canvas pixels equal')
    page.locator('#search').fill('UNITS/');page.screenshot(path=str(evidence/'asset-browser-preview.png'))
    page.locator('#frame').fill('9999');page.locator('#frame').press('Tab');expect(page.locator("#status")).to_contain_text("Frame outside TAB",timeout=15000);assert page.locator('canvas').count()==0;checks.append('invalid frame clears stale preview')
    page.locator('#search').fill('LOFTEMPS');page.locator('#list button').click();expect(page.locator("#status")).to_contain_text("Inspected LOFT",timeout=15000);assert page.locator('canvas').get_attribute('width')=='16';checks.append('raw LOFT preview')
    page.locator('#search').fill('SAMPLE2.CAT');page.locator('#list button').click();expect(page.locator("#status")).to_contain_text("Inspected CAT",timeout=15000);assert len(json.loads(page.locator('#detail').inner_text())['detail']['records'])==40;checks.append('40 real CAT records')
    page.locator('#search').fill('gmgeo1.wav');page.locator('#list button').click();expect(page.locator("#status")).to_contain_text("Inspected WAV",timeout=15000);assert page.locator('audio').count()==1;checks.append('WAV metadata and playback element')
    page.locator('#search').fill('sf-globe-markers.png');page.locator('#list button').click();expect(page.locator("#status")).to_contain_text("Inspected PNG",timeout=15000);assert page.locator('img').count()==1;checks.append('indexed PNG preview')
    archive_hashes=set()
    for i in range(1,5):
        page.locator('#search').fill(f'SFARC{i:02}.SCR');page.locator('#list button').click()
        expect(page.locator("#status")).to_contain_text("Inspected SCR",timeout=15000)
        r=json.loads(page.locator('#detail').inner_text())
        cli=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['path']]))
        assert (r['sourceSha256'],r['detail']['width'],r['detail']['height'])==(cli['sourceSha256'],320,200)
        archive_hashes.add(r['sourceSha256'])
        pal=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['palette']['path'],'32','40','0',str(r['palette']['bank'])]))['detail']['rgb']
        rgba=page.locator('canvas').evaluate('(c)=>Array.from(c.getContext("2d").getImageData(0,0,c.width,c.height).data)')
        expected=[]
        for j in cli['detail']['pixels']:expected.extend(pal[j*3:j*3+3]+[255])
        assert len(rgba)==320*200*4 and rgba==expected
    assert len(archive_hashes)==4
    page.screenshot(path=str(evidence/'archive-art-preview.png'))
    checks.append('four distinct current archive SCRs, 256000 pixels equal CLI palette projection')
    # Independent byte-level reference, not a second invocation of the JS parser.
    for pattern in ['SF_ROOM10.MAP','SFROOM.MCD','SF_ROOM10.RMP']:
        page.locator('#search').fill(pattern);page.locator('#list button').click()
        kind=pattern.split('.')[-1]
        expect(page.locator('#status')).to_contain_text('Inspected '+kind,timeout=15000)
        r=json.loads(page.locator('#detail').inner_text())
        d=r['detail'];raw=(fixture/r['path']).read_bytes()
        cli=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['path']]))
        assert d==cli['detail'] and r['sourceSha256']==hashlib.sha256(raw).hexdigest()
        if kind=='MAP':
            h,w,z=raw[:3];assert (d['height'],d['width'],d['levels'])==(h,w,z)
            assert d['tileParts']==list(raw[3+4*(z-1)*w*h:])
            table=page.locator('table.tile-grid')
            assert table.locator('tbody td').count()==h*w
            assert table.locator('tbody td').all_inner_texts()==['/'.join(str(v) for v in d['tileParts'][i:i+4]) for i in range(0,len(d['tileParts']),4)]
            expect(page.locator('#indexLabel')).to_have_text('MAP level (z)')
            for control in ['widthControl','heightControl','paletteControl','bankControl']:
                expect(page.locator('#'+control)).to_be_hidden()
            assert table.locator('tbody td').first.evaluate("(e)=>getComputedStyle(e).whiteSpace")=='nowrap'
            page.screenshot(path=str(evidence/'terrain-map-layer.png'))
            page.set_viewport_size({'width':375,'height':812})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
            preview=page.locator('#preview')
            assert preview.evaluate("(e)=>e.scrollWidth>e.clientWidth")
            preview.evaluate("(e)=>e.scrollLeft=e.scrollWidth")
            assert preview.evaluate("(e)=>e.scrollLeft>0")
            page.screenshot(path=str(evidence/'terrain-map-mobile.png'),full_page=False)
            page.set_viewport_size({'width':1360,'height':900})
            checks.append('R2.1 MAP context controls and contained horizontal scroll at 375px')
        elif kind=='MCD':
            assert d['frames']==list(raw[:8]) and d['loftIds']==list(raw[8:20]) and d['rawBytes']==list(raw[:62])
            page.locator('#frame').fill('3');page.locator('#frame').press('Tab')
            expect(page.locator('#detail')).to_contain_text('"index": 3,',timeout=15000)
            d=json.loads(page.locator('#detail').inner_text())['detail'];a=raw[3*62:4*62]
            assert d['rawBytes']==list(a) and d['terrainLevel']==int.from_bytes(a[48:49],'little',signed=True)
        else:
            assert d['rawBytes']==list(raw[:24]) and (d['x'],d['y'],d['fileZ'])==(raw[1],raw[0],raw[2])
            assert d['inMapBounds'] is True and d['map']['path'].endswith('SF_ROOM10.MAP')
            assert [v['raw'] for v in d['links']]==list(raw[4:19:3])
        checks.append('R2 real '+kind+' browser, CLI and independent raw-byte agreement')
    assert not errors, errors; browser.close()
after={str(p.relative_to(fixture)):hashlib.sha256(p.read_bytes()).hexdigest() for p in fixture.rglob('*') if p.is_file()};assert before==after;checks.append('all 95 files byte-identical after browsing')
(evidence/'browser-receipt.json').write_text(json.dumps({'evidenceClass':'ACTUAL_CHROMIUM_READ_ONLY_BROWSER_AND_NODE_CLI','checks':checks,'fixture_sha256':'27bca952e7f493d8672c98dcb6a2eccbbd3ed4c3dbf80d38786e78ebbfec75d9','files_unchanged':len(before),'humanAcceptance':'NOT_RUN','engineAuthority':'NOT_RUN'},indent=2)+'\n')
print(json.dumps(checks,indent=2));server.shutdown()
