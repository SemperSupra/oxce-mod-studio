// Read-only live preview named-save diagnostic; disposable mobile browser contexts.
import {chromium,webkit,devices,expect} from 'playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {PNG} from 'pngjs';
import {createHash} from 'node:crypto';
import {parseAllDocuments} from 'yaml';
import assert from 'node:assert/strict';
const url='https://sempersupra.github.io/oxce-mod-studio/preview/';
const evidence=process.env.EVIDENCE_DIR,engine=process.env.MOBILE_ENGINE;
assert.ok(evidence&&['chromium','webkit'].includes(engine));
await mkdir(evidence,{recursive:true});
const {defaultBrowserType,...device}=devices[engine==='chromium'?'Pixel 7':'iPhone 13'];
const browser=await (engine==='chromium'?chromium:webkit).launch({headless:true});
const context=await browser.newContext({...device,serviceWorkers:'block',acceptDownloads:true});
let page;
const r={engine,url,device:engine==='chromium'?'Pixel 7':'iPhone 13',physicalDevice:false,osKeyboard:false,offline:false,files:{},samples:[],events:[],status:'NOT_RUN'};
const hash=b=>createHash('sha256').update(b).digest('hex');
const event=(type,msg)=>{if(r.events.length<350)r.events.push({time:Date.now(),type,message:String(msg).slice(0,600)})};
const id='mobile-a05',name='mobile-named',slot=name+'.sav',quick='_quick_.asav';
function canvas(){return page.locator('#canvas')}
async function fresh(){
 page=await context.newPage();
 page.on('pageerror',e=>event('pageerror',e));page.on('crash',()=>event('page-crash','crashed'));
 page.on('requestfailed',q=>event('requestfailed',q.url()+' '+q.failure()?.errorText));
 page.on('response',resp=>{if(resp.status()>=400)event('response-error',resp.status()+' '+resp.url())});
 const nav=await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});assert.equal(nav.status(),200);
 await page.locator('#project-name').filter({hasText:'Signal Frontier'}).waitFor({timeout:60000});
}
function pngStats(bytes){
 const {data,width,height}=PNG.sync.read(bytes);let dark=0;const colors=new Set();
 for(let i=0;i<data.length;i+=4){if(data[i]<12&&data[i+1]<12&&data[i+2]<12)dark++;if(colors.size<256)colors.add((data[i]<<16)|(data[i+1]<<8)|data[i+2]);}
 return {width,height,darkFraction:dark/(width*height),colorCountCapped:colors.size};
}
async function snap(label){
 const s={label,time:Date.now()};
 try{
  Object.assign(s, await page.evaluate(()=>{
   const c=document.querySelector('#canvas'),stage=document.querySelector('#game-stage');
   const geom=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {hidden:e.hidden,rect:[b.x,b.y,b.width,b.height]}};
   const text=id=>document.getElementById(id)?.textContent?.trim().slice(-1600);
   return {canvas:c?{...geom(c),backing:[c.width,c.height]}:null,stage:geom(stage),viewport:[innerWidth,innerHeight],active:document.activeElement?.id,status:text('status'),error:text('error'),log:text('log'),saveStatus:text('save-status')};
  }));
 }catch(e){s.evaluateError=String(e)}
 try{const b=await page.screenshot({path:evidence+'/'+label+'-page.png',timeout:4500});s.pageSha=hash(b)}catch(e){s.pageShotError=String(e)}
 try{if(await canvas().isVisible()){const b=await canvas().screenshot({path:evidence+'/'+label+'-canvas.png',timeout:4500});s.canvasSha=hash(b);s.canvasPixels=pngStats(b)}}catch(e){s.canvasShotError=String(e)}
 r.samples.push(s);console.log('SAVE_SAMPLE',JSON.stringify(s));await writeFile(evidence+'/result.json',JSON.stringify(r,null,2));return s;
}
async function tap(x,y){
 await canvas().scrollIntoViewIfNeeded({timeout:8000});
 const g=await canvas().evaluate((c,p)=>{
 const b=c.getBoundingClientRect(),s=getComputedStyle(c);
 let w=b.width,h=b.height;
 if(s.objectFit==='contain'){const k=Math.min(w/c.width,h/c.height);w=c.width*k;h=c.height*k}
 const scale=Math.min(c.width/320,c.height/200);
 const px=(c.width-320*scale)/2+p.x*scale,py=(c.height-200*scale)/2+p.y*scale;
 const X=b.x+(b.width-w)/2+px/c.width*w,Y=b.y+(b.height-h)/2+py/c.height*h;
 return {X,Y,rect:[b.x,b.y,b.width,b.height],backing:[c.width,c.height],fit:s.objectFit,hit:document.elementFromPoint(X,Y)===c,viewport:[innerWidth,innerHeight]};
 },{x,y});
 assert.ok(g.hit&&g.X>=0&&g.Y>=0&&g.X<g.viewport[0]&&g.Y<g.viewport[1],'tap misses game canvas '+JSON.stringify(g));
 event('tap',JSON.stringify({x,y,g}));await page.touchscreen.tap(g.X,g.Y);await page.waitForTimeout(1000);
}
async function keyboard(text,enter=true){
 if(!(await page.locator('#text-keyboard').isVisible()))await page.locator('#text-keyboard-toggle').tap();
 const input=page.locator('#game-text');await input.tap();await input.pressSequentially(text,{delay:30});
 assert.equal(await input.inputValue(),text);
 await page.getByRole('button',{name:enter?'Send and Enter':'Send text',exact:true}).tap();
 if(enter)await expect(page.locator('#text-keyboard')).toBeHidden();
}
async function file(name){
 const response=await page.request.get(url+name,{timeout:30000}),bytes=await response.body();
 r.files[name]={status:response.status(),sha256:hash(bytes),bytes:bytes.length};
 assert.equal(response.status(),200);
 if(name==='release.json')await writeFile(evidence+'/release.json',bytes);
}
async function rows(campaignId,includeBytes=null){
 const result=await page.evaluate(async({campaignId,includeBytes})=>{
  const {openIndexedStore}=await import('./workspace/indexeddb.mjs');
  const db=await openIndexedStore();
  try{
   const records=(await db.listSaves(['signal-frontier'])).filter(({key})=>key.length===3&&key[0]==='signal-frontier'&&key[1].endsWith('.'+campaignId)&&/\.(?:a?sav)$/.test(key[2]));
   return (await Promise.all(records.map(async({key,value})=>({key,name:key[2],sha256:value.sha256,version:value.version,
    bytesDigest:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value.bytes)),b=>b.toString(16).padStart(2,'0')).join(''),
    ...(includeBytes===key[2]?{bytes:Array.from(value.bytes)}:{})})))).sort((a,b)=>a.name.localeCompare(b.name));
  }finally{db.close()}
 },{campaignId,includeBytes});
 assert.ok(result.every(x=>x.sha256===x.bytesDigest&&x.version>=1));return result;
}
function campaign(bytes){
 const docs=parseAllDocuments(bytes.toString());assert.equal(docs.length,2);
 for(const d of docs)assert.equal(d.errors.length,0);
 const game=docs.map(d=>d.toJSON()).find(d=>d&&Array.isArray(d.bases));assert.ok(game);
 return {header:docs[0].toJSON(),bases:game.bases,funds:game.funds,end:game.end};
}
async function nativeF5(campaignId,label){
 await canvas().scrollIntoViewIfNeeded();await canvas().focus();await page.keyboard.press('F5');
 await expect.poll(async()=>(await rows(campaignId)).some(x=>x.name===quick),{timeout:25000}).toBe(true);
 const a=(await rows(campaignId,quick)).find(x=>x.name===quick),bytes=Buffer.from(a.bytes);
 assert.equal(a.sha256,hash(bytes));await writeFile(evidence+'/'+label+'.asav',bytes);return {sha256:a.sha256,game:campaign(bytes)};
}
async function prepare(){
 if(await page.locator('#diagnostic-notice').isVisible()){if(!(await page.locator('#allow-diagnostic').isChecked()))await page.locator('#allow-diagnostic').tap();}
 await expect(page.locator('#prepare-stock')).toBeEnabled({timeout:120000});
 await page.locator('#prepare-stock').tap();await page.locator('#start-runtime').waitFor({state:'visible',timeout:120000});await page.locator('#start-runtime').tap();
 await expect(page.locator('#log')).toContainText('OpenXcom started successfully!',{timeout:120000});await page.waitForTimeout(1800);
}
async function pause(){
 await canvas().scrollIntoViewIfNeeded();await canvas().focus();await page.keyboard.press('Escape');await page.waitForTimeout(1000);
}
async function quit(){
 await pause();await snap('pause-before-quit');await tap(128,105);await snap('abandon-confirmation');
 await tap(63,150);await snap('menu-before-quit');await tap(210,156);
 await expect(page.locator('#session-end-title')).toHaveText('Game session ended',{timeout:25000});
}
try{
 await fresh();await Promise.all(['release.json','styles.css','app.mjs','runtime-host.mjs'].map(file));
 assert.equal(r.files['release.json'].sha256,'a8ec4efd0515ef3c60ebaabf663943f79d17e866938dc14a0590255920bd9480','Live release drifted');
 assert.equal(r.files['app.mjs'].sha256,'6eea791bbabe53f9a14ccc330dce3d4a55cee8a5abc6a93cab84d653553e749f');
 assert.equal(r.files['runtime-host.mjs'].sha256,'bf074b1eed5c31ec8120727b8d7f4688b97c9824775d4f5d08caca7de9fbac48');
 await page.locator('#save-id').fill(id);await page.locator('#save-id').blur();
 assert.deepEqual(await rows(id),[]);await snap('landing');await prepare();r.status='STOCK_STARTED';await snap('menu');
 await tap(110,100);await snap('difficulty');await tap(160,41);await snap('new-game');await tap(119,172);await tap(160,102.5);await snap('base-name');
 await keyboard('Mobile Base');await page.waitForTimeout(2500);await snap('base-named');
 const first=await nativeF5(id,'baseline');assert.equal(first.game.bases.length,1);assert.equal(first.game.bases[0].name,'Mobile Base');assert.equal(first.game.end,0);
 r.baseline=first.sha256;const old=await rows(id);assert.equal(old.length,1);r.status='NATIVE_BASELINE_SAVED';await snap('baseline');
 await pause();await snap('pause');await tap(128,83);await snap('save-list');await tap(100,46);
 await keyboard('mobile-cancel',false);await page.locator('#game-text-close').tap();await snap('cancel-name');await tap(220,180);await page.waitForTimeout(4500);
 assert.deepEqual(await rows(id),old);r.cancelUnchanged=true;await snap('cancelled');
 await tap(128,83);await snap('new-save-list');await tap(100,46);await keyboard(name,false);await snap('typed-before-confirmation');
 assert.deepEqual(await rows(id),old);
 await page.getByRole('button',{name:'Send and Enter',exact:true}).tap();
 await expect.poll(async()=>(await rows(id)).some(x=>x.name===slot),{timeout:25000}).toBe(true);
 const named=(await rows(id,slot)).find(x=>x.name===slot),bytes=Buffer.from(named.bytes),game=campaign(bytes);
 assert.equal(hash(bytes),named.sha256);assert.notEqual(named.sha256,first.sha256);assert.equal(game.header.name,name);assert.deepEqual(game.bases,first.game.bases);assert.deepEqual(game.funds,first.game.funds);
 const saved=await rows(id);assert.deepEqual(saved.find(x=>x.name===quick),old[0]);assert.equal(saved.length,2);
 await writeFile(evidence+'/named.sav',bytes);r.saved=saved;r.status='NATIVE_NAMED_SAVE_VERIFIED';await snap('named-committed');
 await quit();assert.deepEqual(await rows(id),saved);r.exitUnchanged=true;await snap('normal-exit');
 await page.close();await fresh();assert.deepEqual(await rows(id),saved);
 await page.locator('#saved-campaign').selectOption(id);await page.locator('#saved-slot').selectOption(slot);await expect(page.locator('#resume-copy')).toBeEnabled();
 await page.locator('#resume-copy').tap();await page.locator('#start-runtime').waitFor({state:'visible',timeout:90000});const resumedId=await page.locator('#save-id').inputValue();assert.match(resumedId,/^resume-/);
 const copy=await rows(resumedId);assert.equal(copy.length,1);assert.equal(copy[0].name,slot);assert.equal(copy[0].sha256,named.sha256);
 await page.locator('#start-runtime').tap();await expect(page.locator('#log')).toContainText('OpenXcom started successfully!',{timeout:120000});
 await expect(page.locator('#log')).toContainText('Loading last saved game',{timeout:60000});await page.waitForTimeout(2500);await snap('resumed');
 const reopened=await nativeF5(resumedId,'resumed');assert.notEqual(reopened.sha256,named.sha256);assert.deepEqual(reopened.game.bases,game.bases);assert.deepEqual(reopened.game.funds,game.funds);
 assert.deepEqual(await rows(id),saved);r.resumed={id:resumedId,originalUnchanged:true,sha256:reopened.sha256,copy};r.status='PASS_EMULATED_MOBILE_ONLINE_NATIVE_NAMED_SAVE_ROUNDTRIP';await snap('reopened-verified');
}catch(e){r.failure=String(e);await snap('failure').catch(()=>{});}
finally{await writeFile(evidence+'/result.json',JSON.stringify(r,null,2));console.log('FINAL_NAMED_SAVE_STATUS',r.status,r.failure??'');await browser.close();}
assert.ok(!r.failure&&r.status==='PASS_EMULATED_MOBILE_ONLINE_NATIVE_NAMED_SAVE_ROUNDTRIP','trial not qualified; retained diagnostic');
