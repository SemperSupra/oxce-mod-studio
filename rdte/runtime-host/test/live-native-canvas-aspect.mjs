// Read-only public deployed preview QA. No deployment, no login, no private input.
// Mobile device *emulation*, not a physical phone or operating-system keyboard.
import { chromium, webkit, devices, expect } from 'playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { parseAllDocuments } from 'yaml';

const mode=process.env.MOBILE_ENGINE;
const evidence=process.env.EVIDENCE_DIR;
assert.ok(evidence && ['chromium','webkit'].includes(mode));
await mkdir(evidence,{recursive:true});
const url='https://sempersupra.github.io/oxce-mod-studio/preview/';
const deviceName=mode==='chromium'?'Pixel 7':'iPhone 13';
const { defaultBrowserType, ...device }=devices[deviceName];
const browser=await (mode==='chromium'?chromium:webkit).launch({headless:true});
const ctx=await browser.newContext({...device,acceptDownloads:true,serviceWorkers:'block'});
const page=await ctx.newPage();
const result={url,engine:mode,device:deviceName,physicalDevice:false,osKeyboard:false,cssMode:process.env.CSS_MODE,stylesheetReceipts:[],runtimeEvents:[],
              baseInput:'NOT_RUN',coldReload:'NOT_RUN',resolution:'NOT_RUN',orientation:'NOT_RUN',errors:[]};
page.on('pageerror',e=>result.errors.push(String(e)));page.on('crash',()=>result.runtimeEvents.push('page crash'));page.on('close',()=>result.runtimeEvents.push('page closed'));page.on('console',m=>{if(m.type()==='error')result.runtimeEvents.push(m.text().slice(0,350));});
const hash=b=>createHash('sha256').update(b).digest('hex');
const originalStyle=await readFile(process.env.BASE_STYLE),variantStyle=await readFile(process.env.CANDIDATE_STYLE);
assert.ok(['baseline','variant'].includes(result.cssMode));
await page.route(url+'styles.css',async route=>{
  const resp=await route.fetch();const bytes=await resp.body();
  const match=hash(bytes)===hash(originalStyle);
  const served=result.cssMode==='variant'&&match?variantStyle:bytes;
  result.stylesheetReceipts.push({url:route.request().url(),liveSha256:hash(bytes),expectedSha256:hash(originalStyle),servedSha256:hash(served),match});
  await route.fulfill({status:resp.status(),contentType:'text/css; charset=utf-8',body:served});
});

const shot=async label=>{await page.screenshot({path:`${evidence}/${label}.png`,fullPage:true});};
const canvas=page.locator('#canvas');
async function dims(){
  return await canvas.evaluate(c=>{const r=c.getBoundingClientRect();return {
    backing:[c.width,c.height], css:[r.width,r.height], client:[c.clientWidth,c.clientHeight],
    viewport:[innerWidth,innerHeight],visualViewport:visualViewport&&[visualViewport.width,visualViewport.height],
    ratioError:Math.abs(r.width/r.height-c.width/c.height)};});
}
async function touch(x,y,refWidth=640,refHeight=400){
  await canvas.scrollIntoViewIfNeeded();
  const b=await canvas.boundingBox(),v=page.viewportSize();
  assert.ok(b&&b.width&&b.height,'canvas unavailable');
  const X=b.x+x*b.width/refWidth,Y=b.y+y*b.height/refHeight;
  assert.ok(X>=0&&X<v.width&&Y>=0&&Y<v.height,`hit outside mobile viewport ${X},${Y} / ${v.width},${v.height}`);
  await page.touchscreen.tap(X,Y);await page.waitForTimeout(1000);
}
async function bridge(){if(!(await page.locator('#text-keyboard').isVisible()))await page.locator('#text-keyboard-toggle').tap();}
async function enterText(value){
  await bridge();const input=page.locator('#game-text');await input.tap();
  assert.equal(await input.getAttribute('inputmode'),'text');
  await input.pressSequentially(value,{delay:35});assert.equal(await input.inputValue(),value);
}
async function escape(){
  await bridge();await page.locator('#game-text-escape').tap();await page.waitForTimeout(350);
  await page.locator('#game-text-close').tap();await page.waitForTimeout(600);
}
async function prepare(){
  await page.locator('#project-name').filter({hasText:'Signal Frontier'}).waitFor({timeout:60000});
  if(await page.locator('#diagnostic-notice').isVisible()){
    result.diagnosticPreview=true;
    if(!(await page.locator('#allow-diagnostic').isChecked()))await page.locator('#allow-diagnostic').tap();
  }
  await expect(page.locator('#prepare-stock')).toBeEnabled({timeout:120000});
  await page.locator('#prepare-stock').tap();
  await page.locator('#start-runtime').waitFor({state:'visible',timeout:120000});
  await page.locator('#start-runtime').tap();
  await expect(page.locator('#log')).toContainText('OpenXcom started successfully!',{timeout:120000});
  await page.waitForTimeout(1500);
}
async function exportNamed(name){
  const collected=[];
  const onDownload=d=>collected.push(d);
  page.on('download',onDownload);
  try{
    await page.locator('#export-saves').tap();
    const deadline=Date.now()+20000;
    let down;
    while(Date.now()<deadline){
      down=collected.find(d=>d.suggestedFilename().endsWith('.sav')&&d.suggestedFilename().includes(name));
      if(down)break;
      await page.waitForTimeout(200);
    }
    assert.ok(down,'named native save export not observed: '+collected.map(d=>d.suggestedFilename()).join(','));
    const path=`${evidence}/${name}.sav`;await down.saveAs(path);
    const bytes=await readFile(path);const docs=parseAllDocuments(bytes.toString());
    for(const doc of docs)assert.equal(doc.errors.length,0);
    const games=docs.map(d=>d.toJSON()).filter(g=>g&&Array.isArray(g.bases));
    assert.equal(games.length,1);const game=games[0];
    return {sha256:hash(bytes),name:game.bases[0].name,bases:game.bases,funds:game.funds,bytes:bytes.length};
  }finally{page.off('download',onDownload);}
}
async function saveNamed(name){
  await escape();await shot('pause-'+name);
  await touch(320,166);await shot('save-list-'+name);
  // Pinned stock ListGamesState new row starts native logical y42 (desktop WASM).
  await touch(210,92);await shot('new-slot-'+name);
  await enterText(name);await page.locator('#game-text-submit').tap();
  await expect(page.locator('#save-status')).toContainText('Saved in this browser',{timeout:20000});
  await page.waitForTimeout(1000);return await exportNamed(name);
}
try{
  const nav=await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});
  assert.equal(nav.status(),200);await page.waitForLoadState('load');assert.ok(result.stylesheetReceipts.length>0&&result.stylesheetReceipts.every(r=>r.match),'live stylesheet did not match pinned preimage');
  const rel=await page.request.get(url+'release.json',{timeout:30000});
  result.release={httpStatus:rel.status()};
  if(rel.ok()){
    const data=await rel.body();
    result.release.sha256=hash(data);assert.equal(result.release.sha256,'f0549e40205efacd50b7c0c7c62e7811e7dd815588f32ad718fbecb976ce7b58','deployed release changed');
    await writeFile(`${evidence}/live-release.json`,data);
    try {const r=JSON.parse(data.toString());result.release.qualifications=r.qualification;result.release.source=r.source??r.revision??null;}catch{}
  }
  result.mobileContext=await page.evaluate(()=>({ua:navigator.userAgent,maxTouchPoints:navigator.maxTouchPoints,
    coarse:matchMedia('(pointer: coarse)').matches,viewport:[innerWidth,innerHeight]}));
  // The WebKit desktop emulator can report zero maxTouchPoints. Demand actual
  // trusted browser touch events from a normal UI tap, not just device metadata.
  await page.locator('#project-name').waitFor({state:'visible',timeout:60000});
  await page.evaluate(()=>{window.__qaTouchEvents=[];for(const t of ['touchstart','touchend','pointerdown','pointerup'])
    addEventListener(t,e=>window.__qaTouchEvents.push({type:e.type,trusted:e.isTrusted,pointerType:e.pointerType??null,touches:e.touches?.length??null}),{capture:true,passive:true});});
  await page.locator('#project-name').tap();
  result.touchEvents=await page.evaluate(()=>window.__qaTouchEvents);
  assert.ok(result.mobileContext.coarse&&result.touchEvents.some(e=>e.trusted&&(e.type==='touchstart'||(e.type==='pointerdown'&&e.pointerType==='touch'))),'mobile emulator did not deliver trusted touch events');
  await shot('live-landing');await prepare();result.initialCanvas=await dims();await shot('native-menu');
  await touch(220,200);await touch(320,82);await touch(238,344);await touch(320,205);await shot('base-prompt');
  await enterText('Mobile Relay 27');await page.locator('#game-text-send').tap();
  await page.locator('#game-text-backspace').tap();await enterText('8');
  await page.locator('#game-text-submit').tap();await page.waitForTimeout(1200);await shot('base-entered');
  const first=await saveNamed('MobileQAFirst');
  assert.equal(first.name,'Mobile Relay 28');assert.equal(first.bases.length,1);
  result.baseInput={status:'PASS_TOUCH_CONTEXT_HTML_BRIDGE_NATIVE_SAVE',...first,bases:undefined,baseKeys:Object.keys(first.bases[0]).length};
  await page.reload({waitUntil:'domcontentloaded',timeout:120000});await prepare();
  await touch(220,256);await shot('native-load-list');await touch(200,92);await page.waitForTimeout(1200);await shot('cold-loaded');
  const second=await saveNamed('MobileQASecond');
  assert.equal(second.name,'Mobile Relay 28');assert.deepEqual(second.bases,first.bases);
  result.coldReload={status:'PASS_EXACT_NATIVE_BASE_OBJECT',sha256:second.sha256,bytes:second.bytes};
  // Rotation remains simulated. Retain the actual viewport/backing metrics.
  const initialViewport=page.viewportSize();
  await page.setViewportSize({width:initialViewport.height,height:initialViewport.width});
  await page.waitForTimeout(1200);result.orientation={status:'EMULATED_VIEWPORT_SWAP',...await dims()};await shot('landscape');
  await page.setViewportSize(initialViewport);await page.waitForTimeout(1000);
  // Reopen actual stock Video tab after preserving both native saves.
  await escape();await touch(256,262);await canvas.screenshot({path:`${evidence}/geoscape-options.png`});
  await touch(96,32);
  async function videoFrame(label){
    const path=`${evidence}/video-${label}.png`;
    const bytes=await canvas.screenshot({path});
    const frame={label,sha256:hash(bytes),dims:await dims(),active:await page.evaluate(()=>({tag:document.activeElement?.tagName,id:document.activeElement?.id}))};
    (result.videoFrames??=[]).push(frame);return frame;
  }
  const before=await videoFrame('before');result.resolution={status:'OBSERVING_UI',before};
  // Stock source: numeric TextEdit width 144..184, y26..43. Click center,
  // not right edge. Actual touch and actual HTML bridge, then capture.
  await touch(326,68);await videoFrame('height-touched');
  await bridge();await videoFrame('bridge-open');
  for(let i=0;i<5;i++)await page.locator('#game-text-backspace').tap();
  await videoFrame('bridge-backspace');
  await enterText('480');await page.locator('#game-text-send').tap();await page.locator('#game-text-close').tap();
  await videoFrame('bridge-entered');
  // The actual mobile bridge supplied 480. Do not mix in supported-mode
  // arrows or portrait modes in this controlled aspect trial.
  await page.keyboard.press('Enter');await page.waitForTimeout(300);
  await videoFrame('after-enter');
  // Apply numeric trial first; do not overwrite its value with an arrow.
  // Map logical 320x200 coordinates through letterbox if backing aspect changes.
  async function touchGame(x,y){
    const d=await dims();const a=d.backing[0]/d.backing[1],t=1.6;
    let nx=x/640,ny=y/400;
    if(a<t)ny=.5+(ny-.5)*a/t;
    if(a>t)nx=.5+(nx-.5)*t/a;
    await touch(nx*640,ny*400);
  }
  async function applyAndReopen(label){
    await touchGame(116,368);await page.waitForTimeout(450);const after=await videoFrame(label+'-applied');
    // Stock confirmation Yes button center 95,130. If no popup appears
    // this ordinary coordinate lies on the globe, so the tap is benign;
    // independently inspect the screenshot before calling it a confirmation.
    await touchGame(190,260);await videoFrame(label+'-after-confirm-tap');
    await escape();await touchGame(256,262);await videoFrame(label+'-options-reopened');
    await touchGame(96,32);await videoFrame(label+'-video-reopened');
    return after;
  }
  const numeric=await applyAndReopen('numeric');
  const reopened=result.videoFrames.at(-1);
  // Actual post-resize touch to the Audio tab and then back to Video.
  await touchGame(96,72);await videoFrame('audio-tab-post-resize');
  await touchGame(96,32);await videoFrame('video-tab-post-resize');
  const changed=numeric.dims.backing[0]!==before.dims.backing[0]||numeric.dims.backing[1]!==before.dims.backing[1];
  result.resolution={before,numeric,reopened,status:changed&&numeric.dims.ratioError<=.02&&reopened.dims.ratioError<=.02?'OBSERVED_GEOMETRY_ALIGNED_NEEDS_VISUAL_REVIEW':'GEOMETRY_OR_APPLICATION_NOT_QUALIFIED',review:'Compare actual numeric confirmation, retained resolution and real options tab touches from screenshots.'};
}
catch(e){result.failure=String(e);try{await shot('failure');}catch{}}
finally{
  await writeFile(`${evidence}/mobile-result.json`,JSON.stringify(result,null,2));
  console.log('LIVE_MOBILE_RESULT',JSON.stringify(result));
  await browser.close();
}
assert.ok(result.baseInput?.status?.startsWith('PASS')&&result.coldReload?.status?.startsWith('PASS'),
  'Touch base and reload qualification incomplete; see exact evidence');
assert.ok(!result.failure && result.resolution?.numeric,'Native resolution observation incomplete; inspect retained evidence');
