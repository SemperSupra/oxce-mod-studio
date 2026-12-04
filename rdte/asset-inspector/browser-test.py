import json,subprocess,hashlib,pathlib,threading,functools,sys,shutil
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright,expect
root=pathlib.Path(__file__).resolve().parent; fixture=pathlib.Path(sys.argv[1]).resolve(); evidence=pathlib.Path(sys.argv[2]).resolve(); evidence.mkdir(parents=True,exist_ok=True)
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
before={str(p.relative_to(fixture)):hashlib.sha256(p.read_bytes()).hexdigest() for p in fixture.rglob('*') if p.is_file()}
checks=[];visual_cases=[];ax_summary={}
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
    # Independently validate the selected embedded PCM against the standard Python wave decoder.
    import io,wave,math,struct
    def independent_pcm(raw,d):
        with wave.open(io.BytesIO(raw),'rb') as w:
            assert (w.getnchannels(),w.getframerate(),w.getsampwidth()*8,w.getnframes())==(d['channels'],d['rate'],d['bits'],d['frames'])
            data=w.readframes(w.getnframes()); scale=128 if w.getsampwidth()==1 else 32768
            samples=[v-128 for v in data] if scale==128 else [v[0] for v in struct.iter_unpack('<h',data)]
            assert d['signal']['sampleCount']==len(samples)
            assert d['signal']['zeroSamples']==sum(v==0 for v in samples)
            assert d['signal']['railSamples']==sum(v in (-scale,scale-1) for v in samples)
            assert abs(d['signal']['rms']-math.sqrt(sum((v/scale)**2 for v in samples)/len(samples)))<=0.000001
            assert abs(d['signal']['peak']-max(abs(v/scale) for v in samples))<=0.000001
    def browser_audio_metadata(seconds):
        audio=page.locator('audio')
        for _ in range(100):
            state=audio.evaluate("(a)=>({ready:a.readyState,duration:a.duration,error:a.error?.code??null,paused:a.paused})")
            if state['error'] or state['ready']>=1:break
            page.wait_for_timeout(50)
        assert state['error'] is None and state['ready']>=1 and abs(state['duration']-seconds)<0.02 and state['paused'],state
    cat=json.loads(page.locator('#detail').inner_text()); raw=(fixture/cat['path']).read_bytes()
    for i in [0,1,39]:
        if i:
            page.locator('#frame').fill(str(i));page.locator('#frame').press('Tab')
            expect(page.locator('#detail')).to_contain_text('"selected": '+str(i)+',',timeout=15000)
        d=json.loads(page.locator('#detail').inner_text())['detail'];assert d['selected']==i
        off,n=struct.unpack_from('<II',raw,i*8);start=off+1+raw[off]
        independent_pcm(raw[start:start+n],d['records'][i])
        browser_audio_metadata(d['records'][i]['seconds'])
        expect(page.locator('audio')).to_have_attribute('aria-label','CAT sample '+str(i)+' playback')
    # R3.1: actual screenshot criticism correction, a short clip must be
    # understandable even when native controls round both times to 0:00.
    expect(page.locator('.audio-review strong')).to_have_text('Sample 40 of 40 (index 39) · 105 ms')
    expect(page.locator('#frame')).to_have_attribute('max','39')
    expect(page.locator('#rawDetails')).not_to_have_attribute('open','')
    play=page.get_by_role('button',name='Play or replay CAT sample 39')
    play.focus();play.press('Enter')
    expect(page.locator('.audio-state')).to_have_text('Playback complete.',timeout=10000)
    play.press('Enter')
    expect(page.locator('.audio-state')).to_have_text('Playback complete.',timeout=10000)
    page.locator('#rawSummary').click();expect(page.locator('#detail')).to_be_visible()
    assert len(json.loads(page.locator('#detail').inner_text())['detail']['records'])==40
    page.locator('#rawSummary').click();expect(page.locator('#detail')).to_be_hidden()
    checks.append('R3.1 short CAT duration/range, keyboard play and replay ended, collapsible full JSON')
    page.locator('#assetPanel').scroll_into_view_if_needed()
    page.screenshot(path=str(evidence/'audio-cat-desktop.png'))
    page.set_viewport_size({'width':320,'height':640})
    page.locator('#preview').scroll_into_view_if_needed()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    page.screenshot(path=str(evidence/'audio-cat-320.png'))
    page.set_viewport_size({'width':1360,'height':900})
    page.locator('#frame').fill('9999');page.locator('#frame').press('Tab')
    expect(page.locator('#status')).to_contain_text('CAT record outside range',timeout=15000);assert page.locator('audio').count()==0
    checks.append('R3 three actual CAT samples: independent PCM, browser decoder metadata, no autoplay, bounded selection and stale preview removal')
    page.locator('#search').fill('gmgeo1.wav');page.locator('#list button').click();expect(page.locator("#status")).to_contain_text("Inspected WAV",timeout=15000);assert page.locator('audio').count()==1;checks.append('WAV metadata and playback element')
    w=json.loads(page.locator('#detail').inner_text());independent_pcm((fixture/w['path']).read_bytes(),w['detail'])
    browser_audio_metadata(w['detail']['seconds'])
    expect(page.locator('.audio-review strong')).to_have_text('2.00 s')
    expect(page.locator('.audio-review')).to_contain_text('Peak -14.8 dBFS')
    page.get_by_role('button',name='Play or replay Selected WAV').click()
    expect(page.locator('.audio-state')).to_have_text('Playback complete.',timeout=10000)
    checks.append('R3.1 actual WAV playback completion, readable precision and duration')
    cli=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),w['path']]))
    assert cli['detail']==w['detail']
    expect(page.locator('.audio-review')).to_contain_text('Listening, game mixing and engine output are not qualified.')
    page.locator('#preview').scroll_into_view_if_needed()
    page.screenshot(path=str(evidence/'audio-wav-desktop.png'))
    (evidence/'audio-qa-receipt.json').write_text(json.dumps({'schema':1,'scope':'DIGITAL_SOURCE_AND_BROWSER_MEDIA_PLAYBACK_EVENTS','public_commit':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'wav':w,'cat':cat,'listeningCritique':'NOT_RUN','actualOutputCapture':'NOT_RUN','enginePlayback':'NOT_RUN','humanAcceptance':'NOT_RUN'},indent=2)+'\n')
    checks.append('R3 actual WAV independent PCM, CLI parity, browser decoder metadata and truthful evidence label')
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
            expect(page.locator('#assetTitle')).to_have_text('SF_ROOM10.MAP')
            expect(page.locator('#list .asset-name')).to_have_text('SF_ROOM10.MAP')
            expect(page.locator('#list button')).to_have_attribute('aria-label',r['path']+' · MAP · '+str(r['size'])+' bytes')
            # Inspect the actual Chromium accessibility tree, not DOM labels alone.
            session=page.context.new_cdp_session(page)
            tree=session.send('Accessibility.getFullAXTree')['nodes']
            exposed=[n for n in tree if not n.get('ignored',False)]
            def role(n): return n.get('role',{}).get('value','')
            def name(n): return n.get('name',{}).get('value','')
            ax_summary={'region_names':[name(n) for n in exposed if role(n)=='region'],
                        'table_count':sum(role(n)=='table' for n in exposed),
                        'row_headers':sum(role(n)=='rowheader' for n in exposed),
                        'column_headers':sum(role(n)=='columnheader' for n in exposed)}
            assert any('Floor / west wall / north wall / object' in n for n in ax_summary['region_names']),ax_summary
            assert ax_summary['table_count']>=1 and ax_summary['row_headers']>=10 and ax_summary['column_headers']>=11,ax_summary
            session.detach()
            checks.append('R2.3 Chromium AX tree exposes named region, table and coordinates')
            expect(page.locator('#mapGuide')).to_contain_text('Floor / west wall / north wall / object')
            preview=page.locator('#preview')
            assert preview.get_attribute('tabindex')=='0' and preview.get_attribute('role')=='region'
            assert preview.get_attribute('aria-labelledby')=='mapGuide'
            for width,height in [(1360,900),(768,1024),(375,812),(320,640)]:
                page.set_viewport_size({'width':width,'height':height})
                preview.evaluate("(e)=>{e.scrollLeft=0;e.scrollTop=0}")
                page.locator('#assetTitle').scroll_into_view_if_needed()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
                expect(page.locator('#mapGuide')).to_be_visible()
                guide=page.locator('#mapGuide')
                guide_before=guide.bounding_box()
                start_image=evidence/f'terrain-map-{width}-start.png'
                page.screenshot(path=str(start_image),animations='disabled')
                overflow=preview.evaluate("(e)=>e.scrollWidth>e.clientWidth")
                record={'viewport':[width,height],'no_page_overflow':True,'legend_visible':True,
                    'scroll_region_named':True,'start_png':start_image.name,'start_sha256':hashlib.sha256(start_image.read_bytes()).hexdigest()}
                if width<=375:
                    assert overflow
                    search_box=page.locator('#search').bounding_box();format_box=page.locator('#type').bounding_box()
                    assert abs(search_box['y']-format_box['y'])<=3
                    assert search_box['x']+search_box['width']<=format_box['x']+1
                    record['compact_filter_row']=True
                    # Tab-focusable scrolling region with a visible keyboard focus cue.
                    preview.focus()
                    assert preview.evaluate("(e)=>document.activeElement===e")
                    preview.press('ArrowRight')
                    # Poll through the already-supported locator CDP evaluation path;
                    # do not weaken the application's CSP to allow string eval.
                    for attempt in range(40):
                        if preview.evaluate("(e)=>e.scrollLeft>0"):
                            break
                        page.wait_for_timeout(50)
                    assert preview.evaluate("(e)=>e.scrollLeft>0"), 'keyboard did not scroll grid'
                    assert preview.evaluate("(e)=>getComputedStyle(e).outlineStyle")!='none'
                    preview.evaluate("(e)=>e.scrollLeft=e.scrollWidth")
                    geom=preview.evaluate("""(e)=>{
                        const r=e.getBoundingClientRect(),th=e.querySelector('tbody th').getBoundingClientRect();
                        const top=e.querySelector('thead th').getBoundingClientRect();
                        return {scroll:e.scrollLeft,left:th.left-r.left,right:th.right-r.left,
                            viewport:e.clientWidth,cornerLeft:top.left-r.left}
                    }""")
                    assert geom['scroll']>0 and -1<=geom['left']<=3 and geom['right']<geom['viewport']
                    assert -1<=geom['cornerLeft']<=3
                    assert abs(guide.bounding_box()['x']-guide_before['x'])<=1
                    # Capture the actual focused task area, not only the top of the app.
                    guide.evaluate("(e)=>e.scrollIntoView({block:'start',inline:'nearest'})")
                    guide_box=guide.bounding_box()
                    assert guide_box['y']>=-2 and guide_box['y']+guide_box['height']<height
                    visible=preview.evaluate("(e)=>{const r=e.getBoundingClientRect();return Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top))}")
                    assert visible>=min(250,preview.evaluate("(e)=>e.clientHeight"))
                    end_image=evidence/f'terrain-map-{width}-scrolled.png'
                    page.screenshot(path=str(end_image),animations='disabled')
                    record['visible_grid_height_px']=round(visible,1)
                    record.update({'keyboard_scroll':True,'sticky_row_header':True,'sticky_corner':True,
                        'legend_stationary':True,'scrolled_png':end_image.name,
                        'scrolled_sha256':hashlib.sha256(end_image.read_bytes()).hexdigest()})
                visual_cases.append(record)
            page.set_viewport_size({'width':1360,'height':900})
            checks.append('R2.2 four-width visual matrix, stationary legend and coordinate headers, keyboard scrolling')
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
    # A real replacement folder exercises directory-input change; Playwright
    # requires a directory path for webkitdirectory, not an empty file list.
    import tempfile
    with tempfile.TemporaryDirectory() as replacement:
        pathlib.Path(replacement,'synthetic.txt').write_text('Synthetic replacement fixture\n')
        page.locator('#folder').set_input_files(replacement)
        page.locator('#search').fill('')
        expect(page.locator('#count')).to_contain_text('1 / 1')
        expect(page.locator('#assetTitle')).to_have_text('Asset preview')
        expect(page.locator('#assetPath')).to_be_hidden()
        expect(page.locator('#refresh')).to_be_disabled()
    checks.append('R2.3 replacement folder resets source identity and disables inspection')
    assert not errors, errors; browser.close()
after={str(p.relative_to(fixture)):hashlib.sha256(p.read_bytes()).hexdigest() for p in fixture.rglob('*') if p.is_file()};assert before==after;checks.append('all 95 files byte-identical after browsing')
(evidence/'browser-receipt.json').write_text(json.dumps({'evidenceClass':'ACTUAL_CHROMIUM_READ_ONLY_BROWSER_AND_NODE_CLI','checks':checks,'fixture_sha256':'27bca952e7f493d8672c98dcb6a2eccbbd3ed4c3dbf80d38786e78ebbfec75d9','files_unchanged':len(before),'humanAcceptance':'NOT_RUN','engineAuthority':'NOT_RUN'},indent=2)+'\n')
(evidence/'visual-qa-receipt.json').write_text(json.dumps({'schema':1,'scope':'ACTUAL_CHROMIUM_GEOMETRY_AND_KEYBOARD','public_commit':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'cases':visual_cases,'ax_summary':ax_summary,'visualCritic':'separate screenshot review required','humanAcceptance':'NOT_RUN','engineAuthority':'NOT_RUN'},indent=2)+'\n')
print(json.dumps(checks,indent=2));server.shutdown()
