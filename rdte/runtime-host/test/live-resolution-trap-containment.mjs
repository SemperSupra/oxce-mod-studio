// Read-only live preview diagnostic; all game state in disposable browser context.
import {chromium,webkit,devices,expect} from 'playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {PNG} from 'pngjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const url='https://sempersupra.github.io/oxce-mod-studio/preview/';
const evidence=process.env.EVIDENCE_DIR,engine=process.env.MOBILE_ENGINE;
assert.ok(evidence&&['chromium','webkit'].includes(engine));
await mkdir(evidence,{recursive:true});
const {defaultBrowserType,...device}=devices[engine==='chromium'?'Pixel 7':'iPhone 13'];
const browser=await (engine==='chromium'?chromium:webkit).launch({headless:true});
const context=await browser.newContext({...device,serviceWorkers:'block',acceptDownloads:true});
const page=await context.newPage();
const r={engine,url,trial:process.env.TRIAL,substitutions:[],device:engine==='chromium'?'Pixel 7':'iPhone 13',physicalDevice:false,osKeyboard:false,files:{},samples:[],events:[],status:'NOT_RUN'};
const hash=b=>createHash('sha256').update(b).digest('hex');
const event=(type,msg)=>{if(r.events.length<250)r.events.push({time:Date.now(),type,message:String(msg).slice(0,600)})};
page.on('pageerror',e=>event('pageerror',e));page.on('crash',()=>event('page-crash','crashed'));
page.on('requestfailed',q=>event('requestfailed',q.url()+' '+q.failure()?.errorText));
page.on('console',m=>{if(['error','warning'].includes(m.type()))event(m.type(),m.text())});
const canvas=page.locator('#canvas');
const candidate=r.trial==='containment';
const pins={'app.mjs':'6eea791bbabe53f9a14ccc330dce3d4a55cee8a5abc6a93cab84d653553e749f','runtime-host.mjs':'bf074b1eed5c31ec8120727b8d7f4688b97c9824775d4f5d08caca7de9fbac48'};
const variantPins={'app.mjs':'ccf6b1fc92179efbc8ef3840cedf3755e1ecb53a7febc711c8dac55c4d7be710','runtime-host.mjs':'8ffbc8c4a9eea1ba4a0d18e21cfc6bd3d85c0e2e810faff2f4b50a00e12e9c13'};
if(candidate){
 for(const [name,expected] of Object.entries(pins)){
  const changed=await readFile(process.env.CANDIDATE_DIR+'/'+name);
  assert.equal(hash(changed),variantPins[name]);
  await page.route(url+name,async route=>{
   const resp=await route.fetch();const bytes=await resp.body();
   const match=resp.ok()&&hash(bytes)===expected;
   r.substitutions.push({name,originalSha:hash(bytes),expected,match,servedSha:match?hash(changed):hash(bytes)});
   await route.fulfill({status:resp.status(),contentType:'text/javascript; charset=utf-8',body:match?changed:bytes});
  });
 }
}
page.on('response',resp=>{if(resp.status()>=400)event('response-error',resp.status()+' '+resp.url())});
function pngStats(bytes){
 const {data,width,height}=PNG.sync.read(bytes);let dark=0;const colors=new Set();
 for(let i=0;i<data.length;i+=4){if(data[i]<12&&data[i+1]<12&&data[i+2]<12)dark++;if(colors.size<256)colors.add((data[i]<<16)|(data[i+1]<<8)|data[i+2]);}
 return {width,height,darkFraction:dark/(width*height),colorCountCapped:colors.size};
}
async function snapshot(label,images=true){
 const s={label,time:Date.now()};
 try{
  Object.assign(s, await page.evaluate(()=>{
   const c=document.querySelector('#canvas'),stage=document.querySelector('#game-stage');
   const geom=e=>{if(!e)return null;const b=e.getBoundingClientRect(),css=getComputedStyle(e);return {hidden:e.hidden,display:css.display,visibility:css.visibility,objectFit:css.objectFit,rect:[b.x,b.y,b.width,b.height],connected:e.isConnected}};
   const text=id=>document.getElementById(id)?.textContent?.trim().slice(-1800);
   return {canvas:c?{...geom(c),backing:[c.width,c.height]}:null,stage:geom(stage),stageAspect:stage?.style.getPropertyValue('--game-aspect'),viewport:[innerWidth,innerHeight],visualViewport:visualViewport&&[visualViewport.width,visualViewport.height,visualViewport.offsetTop],active:document.activeElement?.id,bodyGameActive:document.body?.dataset.gameActive,status:text('status'),error:text('error'),log:text('log'),sessionEnd:{hidden:document.getElementById('session-end')?.hidden,title:text('session-end-title'),detail:text('session-end-detail'),reloadText:text('return-to-workshop'),prepareDisabled:document.getElementById('prepare-stock')?.disabled,exportDisabled:document.getElementById('session-end-export')?.disabled},history:window.__resolutionWitness?.slice(-40)};
  }));
 }catch(e){s.evaluateError=String(e)}
 if(images){
  try{const b=await page.screenshot({path:evidence+'/'+label+'-page.png',timeout:4500});s.pageSha=hash(b)}catch(e){s.pageShotError=String(e)}
  try{if(await canvas.isVisible()){const b=await canvas.screenshot({path:evidence+'/'+label+'-canvas.png',timeout:3500});s.canvasSha=hash(b);s.canvasPixels=pngStats(b)}}catch(e){s.canvasShotError=String(e)}
 }
 r.samples.push(s);console.log('RESOLUTION_SAMPLE',JSON.stringify(s));return s;
}
async function tapGame(x,y){
 await canvas.scrollIntoViewIfNeeded({timeout:8000});
 const g=await canvas.evaluate(c=>{const b=c.getBoundingClientRect(),s=getComputedStyle(c);return {x:b.x,y:b.y,w:b.width,h:b.height,bw:c.width,bh:c.height,fit:s.objectFit}});
 assert.ok(g.w>0&&g.h>0&&g.bw>0&&g.bh>0);
 let width=g.w,height=g.h;
 if(g.fit==='contain'){const k=Math.min(g.w/g.bw,g.h/g.bh);width=g.bw*k;height=g.bh*k;}
 const scale=Math.min(g.bw/320,g.bh/200);
 const px=(g.bw-320*scale)/2+x*scale,py=(g.bh-200*scale)/2+y*scale;
 const X=g.x+(g.w-width)/2+px/g.bw*width,Y=g.y+(g.h-height)/2+py/g.bh*height;
 const v=page.viewportSize();assert.ok(X>=0&&X<v.width&&Y>=0&&Y<v.height,'target outside viewport '+JSON.stringify({X,Y,v}));
 event('tap',JSON.stringify({x,y,X,Y,g}));
 await page.touchscreen.tap(X,Y);await page.waitForTimeout(500);
}
async function file(name){
 const response=await page.request.get(url+name,{timeout:30000});
 const bytes=await response.body();r.files[name]={status:response.status(),sha256:hash(bytes),bytes:bytes.length};
 assert.equal(response.status(),200);
 if(name==='release.json')await writeFile(evidence+'/release.json',bytes);
}
try{
 const nav=await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});assert.equal(nav.status(),200);
 await page.waitForLoadState('load');await Promise.all(['release.json','styles.css','app.mjs','host-feedback.mjs','runtime-host.mjs'].map(file));
 assert.equal(r.files['release.json'].sha256,'a8ec4efd0515ef3c60ebaabf663943f79d17e866938dc14a0590255920bd9480','Live release drifted; do not compare different bytes');
 if(candidate)assert.ok(r.substitutions.length===2&&r.substitutions.every(x=>x.match),'exact module substitutions absent');
 await page.evaluate(()=>{
  window.__resolutionWitness=[];
  const keep=(k,e)=>{if(window.__resolutionWitness.length<300)window.__resolutionWitness.push({k,t:performance.now(),...e})};
  const canvas=document.querySelector('#canvas'),stage=document.querySelector('#game-stage');
  for(const k of ['error','unhandledrejection'])addEventListener(k,e=>{const x=k==='error'?e.error:e.reason;keep(k,{name:x?.name,message:String(x),runtimeError:x instanceof WebAssembly.RuntimeError})});
  if(canvas&&stage){
   new MutationObserver(records=>{for(const t of records)keep('mutation',{id:t.target.id,attr:t.attributeName,val:t.target.getAttribute?.(t.attributeName)})}).observe(stage,{subtree:true,attributes:true,childList:true,attributeFilter:['width','height','hidden','style','class']});
   for(const k of ['webglcontextlost','webglcontextrestored','contextlost','contextrestored'])canvas.addEventListener(k,e=>keep(k,{trusted:e.isTrusted}));
  }
 });
 await page.locator('#project-name').filter({hasText:'Signal Frontier'}).waitFor({timeout:60000});
 if(await page.locator('#diagnostic-notice').isVisible()){if(!(await page.locator('#allow-diagnostic').isChecked()))await page.locator('#allow-diagnostic').tap();}
 await expect(page.locator('#prepare-stock')).toBeEnabled({timeout:120000});await snapshot('landing');
 await page.locator('#prepare-stock').tap();await page.locator('#start-runtime').waitFor({state:'visible',timeout:120000});await page.locator('#start-runtime').tap();
 await expect(page.locator('#log')).toContainText('OpenXcom started successfully!',{timeout:120000});
 await page.waitForTimeout(1800);const menu=await snapshot('menu');
 await tapGame(210,128);await snapshot('options');
 await tapGame(48,16);await snapshot('video');
 await tapGame(164,34);await snapshot('height-focus');
 if(!(await page.locator('#text-keyboard').isVisible()))await page.locator('#text-keyboard-toggle').tap();
 for(let i=0;i<5;i++)await page.locator('#game-text-backspace').tap();
 const input=page.locator('#game-text');await input.tap();await input.pressSequentially('480',{delay:50});assert.equal(await input.inputValue(),'480');
 await page.locator('#game-text-send').tap();await page.locator('#game-text-close').tap();
 await page.keyboard.press('Enter');await page.waitForTimeout(400);await snapshot('before-apply');
 r.status='APPLY_ATTEMPTED';
 await tapGame(58,184);
 for(let i=0;i<5;i++){await snapshot('apply-'+i,i===0||i===4);await page.waitForTimeout(600);}
 const last=r.samples.at(-1),first=menu.canvas?.backing;const traps=r.events.filter(e=>e.type==='pageerror'&&/Out of bounds memory access|WebAssembly.RuntimeError|RuntimeError/i.test(e.message));
 if(candidate&&traps.length&&last.stage?.hidden&&last.sessionEnd?.hidden===false&&last.sessionEnd?.title==='Game stopped unexpectedly'&&last.sessionEnd.prepareDisabled===true&&last.sessionEnd.exportDisabled===false&&last.sessionEnd.reloadText==='Reload workshop'){
  r.status='OBSERVED_REAL_TRAP_CONTAINED_RELOAD_REQUIRED';
 }else if(traps.length||r.samples.some(s=>s.label.startsWith('apply-')&&s.canvasPixels&&s.canvasPixels.darkFraction>.98)){
  r.status='RENDERER_FAILURE_TRAP_OR_BLACK_FRAME';
 }else 
 if(last.canvas&&last.stage&&!last.stage.hidden&&last.canvas.rect[2]>0&&last.canvas.rect[3]>0){
  if(first?.[0]===last.canvas.backing[0]&&first?.[1]===last.canvas.backing[1]){
   r.status='NO_BACKING_CHANGE_REVIEW_INPUT_OR_CONFIRMATION';
  } else {
   const d=last.canvas;r.aspectMismatch=Math.abs(d.rect[2]/d.rect[3]-d.backing[0]/d.backing[1]);
   await tapGame(95,130);await snapshot('confirmed');
   await tapGame(210,128);await snapshot('reopened');
   await tapGame(48,36);await snapshot('audio-tab');
   await tapGame(48,16);await snapshot('video-tab');
   const [audio,video]=r.samples.slice(-2);r.status=audio.canvasSha&&video.canvasSha&&audio.canvasSha!==video.canvasSha&&audio.canvasPixels?.darkFraction<.98&&video.canvasPixels?.darkFraction<.98?'OBSERVED_CHANGED_BACKING_AND_DISTINCT_POST_RESIZE_SCREENS_NEEDS_VISUAL_REVIEW':'RENDERER_FAILURE_FROZEN_OR_BLACK_AFTER_TAPS';
  }
 }else r.status='OBSERVED_HIDDEN_OR_ABSENT_CANVAS_AFTER_APPLY';
}catch(e){r.failure=String(e);await snapshot('failure').catch(()=>{});}
finally{
 await writeFile(evidence+'/result.json',JSON.stringify(r,null,2));console.log('FINAL_RESOLUTION_STATUS',r.status,r.failure??'');
 await browser.close();
}
assert.ok(!r.failure&&(candidate?r.status==='OBSERVED_REAL_TRAP_CONTAINED_RELOAD_REQUIRED':r.status==='OBSERVED_CHANGED_BACKING_AND_DISTINCT_POST_RESIZE_SCREENS_NEEDS_VISUAL_REVIEW'),'trial not qualified; retained diagnostic');
