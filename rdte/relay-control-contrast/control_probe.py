"""Public free-tier, stock native final-turn control/contrast A/B. No engine patches."""
import hashlib, json, os, shutil, subprocess as sp, time
from pathlib import Path
from zipfile import ZipFile
from collections import Counter
import yaml
from PIL import Image, ImageChops

ROOT=Path(os.environ['RUNNER_TEMP'])
OUT=ROOT/'control-evidence'
OUT.mkdir()
PROFILE=ROOT/'profile'
CELL=os.environ['CELL']
DIGEST=os.environ['GAME_DIGEST']
STOCK=ROOT/'oxce-build/bin/openxcom'
CONTENT=ROOT/'build-duration/signal-frontier-source.zip'
def sha(b):return hashlib.sha256(b).hexdigest()
def ck(v,msg): assert v,msg
def run(*a,**kw): return sp.run(a,check=True,**kw)
def x(*a):run('xdotool',*map(str,a))
def load(raw):
    h,g=yaml.safe_load_all(raw)
    ck(h['version']=='Extended 8.6.5' and h['mods']==['signal-frontier ver: 0.1.0'],'wrong stock save')
    return h,g
def state(raw):
    _,g=load(raw)
    if g.get('battleGame'):g['battleGame'].pop('animFrame',None)
    return g
def wait(predicate,reason,limit=25):
    end=time.monotonic()+limit
    while time.monotonic()<end:
        ck(proc.poll() is None,'unexpected runtime exit')
        if predicate(): return
        time.sleep(.2)
    raise RuntimeError(reason)
def frame(name):
    p=OUT/(name+'.png');run('scrot','-o',str(p),stdout=sp.DEVNULL)
    im=Image.open(p).convert('RGB');ck(im.size==(640,400),'unexpected display size')
    return im
def ocr(im,box=None):
    if box: im=im.crop(box)
    im=im.resize((im.width*3,im.height*3),Image.Resampling.NEAREST)
    import io
    buf=io.BytesIO();im.save(buf,format='PNG')
    return sp.run(['tesseract','stdin','stdout','--psm','6'],input=buf.getvalue(),capture_output=True,check=True,env=dict(os.environ,OMP_THREAD_LIMIT='1')).stdout.decode().upper().strip()
def click(xx,yy): x('mousemove',xx,yy);time.sleep(.15);x('click',1);time.sleep(.5)
def checkruntime():
    if log.exists():ck(not any(e in log.read_text(errors='replace') for e in ('[ERROR]','[FATAL]')),'stock runtime error')

def label(name,im,box):
    value=ocr(im,box); print('OCR',name,repr(value),flush=True)
    (OUT/(name+'.ocr.txt')).write_text(value+'\n')
    return value

def wait_screen(name,keywords,timeout=24):
    start=time.monotonic()
    while time.monotonic()-start<timeout:
        im=frame(name+'-poll')
        words=ocr(im)
        if all(word in words for word in keywords):
            frame(name)
            return
        time.sleep(.6)
    raise RuntimeError(f'missing screen {name}: {words!r}')
def assert_crop_equal(a,b,region,what):
    ck(ImageChops.difference(a.crop(region),b.crop(region)).getbbox() is None,what)

ck(sha(CONTENT.read_bytes())==DIGEST,'source archive mismatch')
source=ROOT/'seed/campaign-opening/087-select-4.sav'
seed=source.read_bytes()
ck(sha(seed)=='e0ba27e2213fd6e25ca2ec0010bfbabb1ecd1a4897129fd344edaee3dbc81fba','seed mismatch')
_,pre=load(seed)
ck(pre['battleGame']['turn']==9,'seed turn mismatch')
(PROFILE/'config').mkdir(parents=True)
with ZipFile(CONTENT) as z:z.extractall(PROFILE)
for folder in ('common','standard'):shutil.copytree(ROOT/'oxce-src/bin'/folder,PROFILE/'data'/folder)
(PROFILE/'config/options.cfg').write_text('''options:
  fullscreen: false
  displayWidth: 640
  displayHeight: 400
  musicVolume: 0
  soundVolume: 0
  autosave: true
  customInitialBase: false
mods:
  - id: signal-frontier
    active: true
''')
save_dir=PROFILE/'user/signal-frontier';save_dir.mkdir(exist_ok=True)
slot=save_dir/'Relay-control-seed.sav';slot.write_bytes(seed)
quick=save_dir/'_quick_.asav'
auto=save_dir/'_autogeo_.asav'
log=PROFILE/'user/openxcom.log'
with (OUT/'console.txt').open('w') as stream:
    proc=sp.Popen([str(STOCK),'-data',str(PROFILE/'data'),'-user',str(PROFILE/'user'),'-config',str(PROFILE/'config'),'-load',slot.name],cwd=PROFILE,env=dict(os.environ,SDL_AUDIODRIVER='dummy'),stdout=stream,stderr=sp.STDOUT)
    try:
        wait(lambda:log.exists() and 'Loading saved game passed as parameter' in log.read_text(errors='replace'),'stock load')
        time.sleep(2.5);x('mousemove',440,230);time.sleep(.3);frame('turn-nine')
        x('key','F5');wait(lambda:quick.exists() and quick.stat().st_size>0,'pre-action quicksave')
        time.sleep(.35);actual=quick.read_bytes();(OUT/'before.sav').write_bytes(actual);ck(state(actual)==state(seed),'pre-action stock save changed');quick.unlink()
        x('key','BackSpace');time.sleep(5)
        for k in range(7):
            im=frame(f'resolve-{k:02}')
            words=ocr(im);print('SCREEN',k,repr(words[:180]),flush=True)
            if 'SITE SECURED' in words or 'RATING' in words and 'TOTAL' in words:break
            if 'TURN' in words and ('PRESS' in words or 'CLICK' in words) or 'UNCONSCIOUS' in words or 'DIED' in words:
                x('key','Return');time.sleep(3)
            else:time.sleep(2)
        else: raise RuntimeError('No site-secured debrief')
        x('mousemove',440,230);time.sleep(.3)
        score=frame('score-idle')
        score_words=label('score-idle',score,None)
        ck('SITE SECURED' in score_words,'bad initial score page') # Full-screen TOTAL OCR is unstable for the unchanged baseline; later strategic oracle checks exact outcome.
        label('stats-idle-label',score,(510,360,589,384))
        label('ok-idle-label',score,(49,360,99,384))
        x('mousemove',492,363);time.sleep(.3);hover=frame('stats-hover')
        # Pointer stays left of label; hover behavior tested at label ROI, not asserted to be decorative highlight.
        assert_crop_equal(score,hover,(510,362,589,382),'hover altered idle text')
        x('mousedown',1);time.sleep(.5);pressed=frame('stats-pressed')
        label('stats-pressed-label',pressed,(510,360,589,384))
        ck(ImageChops.difference(score.crop((510,362,589,382)),pressed.crop((510,362,589,382))).getbbox() is not None,'no native pressed label change')
        x('mouseup',1);x('mousemove',440,230);time.sleep(.5)
        stats=frame('stats-released-loot')
        label('loot-label',stats,(510,360,589,384))
        ck(ImageChops.difference(score.crop((30,45,590,300)),stats.crop((30,45,590,300))).getbbox() is not None,'STATS click did not change page')
        click(492,363);x('mousemove',440,230);time.sleep(.3)
        loot=frame('loot-released-score');label('score-label',loot,(510,360,589,384))
        ck(ImageChops.difference(stats.crop((30,45,590,300)),loot.crop((30,45,590,300))).getbbox() is not None,'LOOT click did not change page')
        click(492,363);x('mousemove',440,230);time.sleep(.3);back=frame('score-cycle-restored')
        assert_crop_equal(score,back,(20,20,620,390),'SCORE did not restore original page')
        # Confirm with real mouse; preserve pressed pixels before release.
        x('mousemove',35,363);time.sleep(.25);frame('ok-hover')
        x('mousedown',1);time.sleep(.5);okdown=frame('ok-pressed')
        ck(ImageChops.difference(score.crop((49,362,99,382)),okdown.crop((49,362,99,382))).getbbox() is not None,'no native OK pressed change')
        label('ok-pressed-label',okdown,(49,360,99,384))
        x('mouseup',1);x('mousemove',440,230)
        wait_screen('roster-idle',['LOST IN SERVICE'])
        roster=frame('roster-idle');label('roster-row',roster,(20,58,600,85))
        label('roster-ok-label',roster,(280,352,360,384))
        # Verify native keyboard-confirm path distinct from mouse confirm; do not claim independent focus support.
        x('key','Return')
        wait(lambda:auto.exists() and auto.stat().st_size>0,'post-debrief strategic autosave',18)
        time.sleep(.2);raw=auto.read_bytes();(OUT/'strategic.sav').write_bytes(raw)
        h,g=load(raw);ck(not g.get('battleGame'),'battle remained after keyboard confirmation')
        ck(g['missionStatistics'][0]['success'] and g['missionStatistics'][0]['score']==16 and g['missionStatistics'][0]['type']=='STR_SF_RELAY','wrong mission outcome')
        ck(slot.read_bytes()==seed and source.read_bytes()==seed,'original seed modified')
        checkruntime();frame('globe')
        receipt={'cell':CELL,'candidateArchive':DIGEST,'seedSha256':sha(seed),'preStateSha256':sha(actual),'strategicSha256':sha(raw),'controls':'STATS three page cycle, native press/hover/idle, OK mouse then roster keyboard Return','score':g['missionStatistics'][0]['score'],'engine':'Extended 8.6.5','rng':g['rng']}
        (OUT/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
        print('PASS native controls',receipt,flush=True)
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:proc.wait(timeout=5)
            except sp.TimeoutExpired:proc.kill();proc.wait()
        if log.exists():shutil.copyfile(log,OUT/'openxcom.log')
