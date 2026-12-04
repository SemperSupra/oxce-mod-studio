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
    r=json.loads(page.locator('#detail').text_content());cli=json.loads(subprocess.check_output(['node',str(root/'cli.mjs'),'inspect',str(fixture),r['path'],'32','40','32']))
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
    # Exact selected catalog clip: independent Python extraction and actual
    # media-element playback, with Web Audio signal observation.
    import struct,io,wave,math
    audio_checks=[]
    def verify_audio(kind):
        r=json.loads(page.locator('#detail').text_content());d=r['detail'];a=d['selected'] if kind=='CAT' else d
        raw=(fixture/r['path']).read_bytes()
        if kind=='CAT':
            off,n=struct.unpack_from('<II',raw,a['index']*8)
            start=off+1+raw[off];raw=raw[start:start+n]
        assert hashlib.sha256(raw).hexdigest()==a['clipSha256']
        with wave.open(io.BytesIO(raw)) as w:
            assert w.getframerate()==a['rate'] and w.getnframes()==a['frames']
            samples=struct.unpack('<'+'h'*w.getnframes(),w.readframes(w.getnframes()))
        peak=max(abs(s) for s in samples)/32768
        rms=math.sqrt(sum((s/32768)**2 for s in samples)/len(samples))
        assert abs(peak-a['metrics'][0]['peak'])<1e-7 and abs(rms-a['metrics'][0]['rms'])<1e-7
        assert page.locator('#rawDetails').get_attribute('open') is None
        expect(page.locator('#semanticSummary')).to_contain_text('Duration')
        canvas=page.locator('.audio-wave')
        scale=float(canvas.get_attribute('data-display-scale'))
        assert peak<=scale and scale in [.125,.25,.5,1]
        expect(page.locator('.audio-caption')).to_contain_text(str(round(a['seconds']*1000))+' ms')
        expect(page.locator('.audio-axis').first).to_contain_text('Playback unchanged')
        assert page.locator('#semanticSummary').bounding_box()['y'] < canvas.bounding_box()['y']
        assert canvas.bounding_box()['height']>=95
        # The waveform uses a display scale only; source PCM hash and media volume must remain unchanged.
        assert page.locator('audio').evaluate('(e)=>e.volume')==1
        media=page.locator('audio');assert media.count()==1
        # The actual HTMLMediaElement must decode the Blob and advance.
        for _ in range(40):
            if media.evaluate("(e)=>e.readyState>=1"):break
            page.wait_for_timeout(50)
        assert abs(media.evaluate("(e)=>e.duration")-a['seconds'])<.002
        # Capture decoded audio graph output, not merely an element in the DOM.
        result=media.evaluate("""async e=>{
          const ctx=new AudioContext(),node=ctx.createMediaElementSource(e),an=ctx.createAnalyser();
          an.fftSize=1024;node.connect(an);an.connect(ctx.destination);
          await ctx.resume();const values=new Float32Array(an.fftSize);
          let peak=0;await e.play();
          for(let i=0;i<80;i++){
            an.getFloatTimeDomainData(values);
            for(const v of values)peak=Math.max(peak,Math.abs(v));
            if(e.ended||e.currentTime>.25)break;
            await new Promise(resolve=>setTimeout(resolve,5));
          }
          const time=e.currentTime;e.pause();await ctx.close();
          return {peak,time};
        }""")
        assert result['peak']>0.001 and result['time']>0,result
        audio_checks.append({'kind':kind,'index':a['index'],'clip_sha256':a['clipSha256'],'source_peak':peak,'source_rms':rms,'actual_media_graph':result})
    page.locator('#search').fill('SAMPLE2.CAT');page.locator('#list button').click()
    expect(page.locator('#status')).to_contain_text('Inspected CAT',timeout=15000)
    assert len(json.loads(page.locator('#detail').text_content())['detail']['records'])==40
    page.locator('#frame').fill('5');page.locator('#frame').press('Tab')
    expect(page.locator('#semanticSummary')).to_contain_text('ID 5',timeout=15000)
    verify_audio('CAT')
    page.locator('#assetPanel').scroll_into_view_if_needed()
    page.screenshot(path=str(evidence/'audio-cat-preview.png'))
    page.locator('#frame').fill('9999');page.locator('#frame').press('Tab')
    expect(page.locator('#status')).to_contain_text('CAT record outside range',timeout=15000)
    assert page.locator('audio').count()==0 and page.locator('#semanticSummary').text_content()==''
    checks.append('R3 selected CAT PCM source and actual playback graph; invalid selection clears audio')
    page.locator('#search').fill('gmgeo1.wav');page.locator('#list button').click()
    expect(page.locator('#status')).to_contain_text('Inspected WAV',timeout=15000)
    verify_audio('WAV')
    page.set_viewport_size({'width':375,'height':812})
    page.locator('#assetTitle').evaluate("(e)=>e.scrollIntoView({block:'start',inline:'nearest'})")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    assert page.locator('.audio-wave').bounding_box()['height']>=95
    assert page.locator('audio').bounding_box()['y']+page.locator('audio').bounding_box()['height']<=812
    page.screenshot(path=str(evidence/'audio-wav-mobile.png'))
    page.set_viewport_size({'width':1360,'height':900})
    checks.append('R3.1 actual WAV playback, PCM metrics, labeled display scale and focused mobile task')

    page.locator('#search').fill('sf-globe-markers.png');page.locator('#list button').click();expect(page.locator("#status")).to_contain_text("Inspected PNG",timeout=15000);assert page.locator('img').count()==1;checks.append('indexed PNG preview')
    archive_hashes=set()
    for i in range(1,5):
        page.locator('#search').fill(f'SFARC{i:02}.SCR');page.locator('#list button').click()
        expect(page.locator("#status")).to_contain_text("Inspected SCR",timeout=15000)
        r=json.loads(page.locator('#detail').text_content())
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
        r=json.loads(page.locator('#detail').text_content())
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
                page.locator('#assetTitle').scroll_into_view_if_needed()
                preview.evaluate("(e)=>{e.scrollLeft=0;e.scrollTop=0}")
                assert preview.evaluate("(e)=>e.scrollLeft")<=1
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
                expect(page.locator('#mapGuide')).to_be_visible()
                guide=page.locator('#mapGuide')
                guide_before=guide.bounding_box()
                start_image=evidence/f'terrain-map-{width}-start.png'
                page.screenshot(path=str(start_image),animations='disabled')
                overflow=preview.evaluate("(e)=>e.scrollWidth>e.clientWidth")
                record={'viewport':[width,height],'no_page_overflow':True,'legend_visible':True,
                    'scroll_region_named':True,'start_scroll_left':preview.evaluate('(e)=>e.scrollLeft'),'start_png':start_image.name,'start_sha256':hashlib.sha256(start_image.read_bytes()).hexdigest()}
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
                        'legend_stationary':True,'end_scroll_left':preview.evaluate('(e)=>e.scrollLeft'),'scrolled_png':end_image.name,
                        'scrolled_sha256':hashlib.sha256(end_image.read_bytes()).hexdigest()})
                visual_cases.append(record)
            page.set_viewport_size({'width':1360,'height':900})
            checks.append('R2.2 four-width visual matrix, stationary legend and coordinate headers, keyboard scrolling')
        elif kind=='MCD':
            assert d['frames']==list(raw[:8]) and d['loftIds']==list(raw[8:20]) and d['rawBytes']==list(raw[:62])
            page.locator('#frame').fill('3');page.locator('#frame').press('Tab')
            expect(page.locator('#detail')).to_contain_text('"index": 3,',timeout=15000)
            d=json.loads(page.locator('#detail').text_content())['detail'];a=raw[3*62:4*62]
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
(evidence/'audio-qa-receipt.json').write_text(json.dumps({'schema':1,'scope':'ACTUAL_BROWSER_MEDIA_GRAPH_AND_INDEPENDENT_PCM','checks':audio_checks,'physicalSpeaker':'NOT_RUN','listeningAcceptance':'NOT_RUN'},indent=2)+'\n')
print(json.dumps(checks,indent=2));server.shutdown()
