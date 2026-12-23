// Read-only live preview diagnostic; all game state in disposable browser context.
import {chromium,webkit,devices,expect} from 'playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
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
const r={engine,url,device:engine==='chromium'?'Pixel 7':'iPhone 13',physicalDevice:false,osKeyboard:false,files:{},samples:[],events:[],status:'NOT_RUN'};
const hash=b=>createHash('sha256').update(b).digest('hex');
const event=(type,msg)=>{if(r.events.length<250)r.events.push({time:Date.now(),type,message:String(msg).slice(0,600)})};
page.on('pageerror',e=>event('pageerror',e));page.on('crash',()=>event('page-crash','crashed'));
page.on('requestfailed',q=>event('requestfailed',q.url()+' '+q.failure()?.errorText));
page.on('console',m=>{if(['error','warning'].includes(m.type()))event(m.type(),m.text())});
const canvas=page.locator('#canvas');
async function snapshot(label,images=true){
 const s={label,time:Date.now()};
 try{
  Object.assign(s, await page.evaluate(()=>{
   const c=document.querySelector('#canvas'),stage=document.querySelector('#game-stage');
   const geom=e=>{if(!e)return null;const b=e.getBoundingClientRect(),css=getComputedStyle(e);return {hidden:e.hidden,display:css.display,visibility:css.visibility,objectFit:css.objectFit,rect:[b.x,b.y,b.width,b.height],connected:e.isConnected}};
   const text=id=>document.getElementById(id)?.textContent?.trim().slice(-1800);
   return {canvas:c?{...geom(c),backing:[c.width,c.height]}:null,stage:geom(stage),stageAspect:stage?.style.getPropertyValue('--game-aspect'),viewport:[innerWidth,innerHeight],visualViewport:visualViewport&&[visualViewport.width,visualViewport.height,visualViewport.offsetTop],active:document.activeElement?.id,bodyGameActive:document.body?.dataset.gameActive,status:text('status'),error:text('error'),log:text('log'),history:window.__resolutionWitness?.slice(-40)};
  }));
 }catch(e){s.evaluateError=String(e)}
 if(images){
  try{const b=await page.screenshot({path:evidence+'/'+label+'-page.png',timeout:4500});s.pageSha=hash(b)}catch(e){s.pageShotError=String(e)}
  try{if(await canvas.isVisible()){const b=await canvas.screenshot({path:evidence+'/'+label+'-canvas.png',timeout:3500});s.canvasSha=hash(b)}}catch(e){s.canvasShotError=String(e)}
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
 await page.evaluate(()=>{
  window.__resolutionWitness=[];
  const keep=(k,e)=>{if(window.__resolutionWitness.length<300)window.__resolutionWitness.push({k,t:performance.now(),...e})};
  const canvas=document.querySelector('#canvas'),stage=document.querySelector('#game-stage');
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
 const last=r.samples.at(-1),first=menu.canvas?.backing;
 if(last.canvas&&last.stage&&!last.stage.hidden&&last.canvas.rect[2]>0&&last.canvas.rect[3]>0){
  if(first?.[0]===last.canvas.backing[0]&&first?.[1]===last.canvas.backing[1]){
   r.status='NO_BACKING_CHANGE_REVIEW_INPUT_OR_CONFIRMATION';
  } else {
   const d=last.canvas;r.aspectMismatch=Math.abs(d.rect[2]/d.rect[3]-d.backing[0]/d.backing[1]);
   await tapGame(95,130);await snapshot('confirmed');
   await tapGame(210,128);await snapshot('reopened');
   await tapGame(48,36);await snapshot('audio-tab');
   await tapGame(48,16);await snapshot('video-tab');
   r.status='OBSERVED_CHANGED_BACKING_AND_POST_RESIZE_TAPS_NEEDS_VISUAL_REVIEW';
  }
 }else r.status='OBSERVED_HIDDEN_OR_ABSENT_CANVAS_AFTER_APPLY';
}catch(e){r.failure=String(e);await snapshot('failure').catch(()=>{});}
finally{
 await writeFile(evidence+'/result.json',JSON.stringify(r,null,2));console.log('FINAL_RESOLUTION_STATUS',r.status,r.failure??'');
 await browser.close();
}
assert.ok(!r.failure&&r.status==='OBSERVED_CHANGED_BACKING_AND_POST_RESIZE_TAPS_NEEDS_VISUAL_REVIEW','resolution not qualified; retained diagnostic');
