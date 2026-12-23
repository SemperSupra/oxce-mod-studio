// Read-only live preview actual service-worker stock pack and cold offline named-save diagnostic; disposable mobile browser contexts.
import {chromium,webkit,devices,expect} from 'playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {PNG} from 'pngjs';
import {createHash} from 'node:crypto';
import {parseAllDocuments} from 'yaml';
import assert from 'node:assert/strict';
// Exact-byte forwarding for public assets only. Stop all origin responses for the outage.
const upstream='https://sempersupra.github.io/oxce-mod-studio/preview/';
let outage=false,served=0,blocked=0;
const server=createServer(async(req,res)=>{
 if(outage){blocked++;res.destroy();return;}
 if(req.method!=='GET'||!req.url.startsWith('/preview/')){res.writeHead(404).end();return;}
 try{
  const path=req.url.slice('/preview/'.length),dest=new URL(path,upstream);
  if(!dest.href.startsWith(upstream))throw new Error('outside pinned public static release');
  const response=await fetch(dest,{redirect:'error',signal:AbortSignal.timeout(60000)});
  const bytes=Buffer.from(await response.arrayBuffer());
  if(outage){blocked++;res.destroy();return;}
  served++;
  res.writeHead(response.status,{'content-type':response.headers.get('content-type')||'application/octet-stream',
    'cache-control':'no-store','content-length':bytes.length});res.end(bytes);
 }catch(e){if(outage){blocked++;res.destroy();return;}res.writeHead(502).end(String(e));}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const url='http://127.0.0.1:'+server.address().port+'/preview/';
const evidence=process.env.EVIDENCE_DIR,engine=process.env.MOBILE_ENGINE;
assert.ok(evidence&&engine==='webkit');
await mkdir(evidence,{recursive:true});
const {defaultBrowserType,...device}=devices[engine==='chromium'?'Pixel 7':'iPhone 13'];
const browser=await (engine==='chromium'?chromium:webkit).launch({headless:true});
const context=await browser.newContext({...device,serviceWorkers:'allow',acceptDownloads:true});
let page;
const r={engine,url,upstream,transport:'loopback forwarding with no-store HTTP and abrupt origin resets',device:engine==='chromium'?'Pixel 7':'iPhone 13',physicalDevice:false,osKeyboard:false,offline:false,cacheWitness:null,navigation:[],files:{},samples:[],events:[],status:'NOT_RUN'};
const hash=b=>createHash('sha256').update(b).digest('hex');
const event=(type,msg)=>{if(r.events.length<350)r.events.push({time:Date.now(),type,message:String(msg).slice(0,600)})};
const id='mobile-origin-outage-a06',name='mobile-named',slot=name+'.sav',quick='_quick_.asav';
function canvas(){return page.locator('#canvas')}
async function fresh(){
 page=await context.newPage();
 page.on('pageerror',e=>event('pageerror',e));page.on('crash',()=>event('page-crash','crashed'));
 page.on('requestfailed',q=>event('requestfailed',q.url()+' '+q.failure()?.errorText));
 page.on('response',resp=>{if(resp.status()>=400)event('response-error',resp.status()+' '+resp.url())});
 const nav=await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});assert.ok(nav);assert.equal(nav.status(),200);r.navigation.push({status:nav.status(),fromServiceWorker:nav.fromServiceWorker(),online:await page.evaluate(()=>navigator.onLine)});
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

let manifest;
async function installStockOfflinePack(){
 const manifestResponse=await page.request.get(url+'precache.json',{timeout:30000}),manifestBytes=await manifestResponse.body();
 assert.equal(manifestResponse.status(),200);manifest=JSON.parse(manifestBytes);
 assert.equal(manifest.format,'oxce-workshop/precache/v1');
 assert.equal(hash(Buffer.from(JSON.stringify(manifest.files))),manifest.release);
 await writeFile(evidence+'/precache.json',manifestBytes);
 const workerResponse=await page.request.get(url+'sw.js',{timeout:30000}),workerBytes=await workerResponse.body();
 assert.equal(workerResponse.status(),200);assert.ok(workerBytes.toString().includes(manifest.release));
 assert.equal(hash(manifestBytes),'0de20bb135b954df36a7825c3059017790996e1ae1a1600b063aab86bc483f4e');assert.equal(hash(workerBytes),'99173862cb0dde5b9350d8dc3552676d3b9d0a2f3b3f36c337c20a97d86a7a80');
 await writeFile(evidence+'/sw.js',workerBytes);
 r.manifest={sha256:hash(manifestBytes),release:manifest.release,workerSha256:hash(workerBytes),entries:manifest.files.length,
  shellEntries:manifest.files.filter(x=>x.offline!==false).length,
  stockEntries:manifest.files.filter(x=>x.onDemand==='content'||x.onDemand==='engine:stock').length};
 assert.ok(r.manifest.shellEntries>0&&r.manifest.stockEntries>0);
 r.status='OFFLINE_MANIFEST_VERIFIED';await snap('manifest-verified');
 await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.state??null),{timeout:180000}).toBe('activated');
 await expect(page.locator('#offline-pack')).toBeEnabled({timeout:30000});await page.locator('#offline-engine').selectOption('stock');
 await page.locator('#offline-pack').tap();
 let state;
 await expect.poll(async()=>{state=await page.locator('#pack-status').textContent();r.packStatus=state;
    return /Selected game and project saved for offline use|failed|unavailable/i.test(state??'')}, {timeout:300000}).toBe(true);
 assert.match(state,/Selected game and project saved for offline use/);
 r.cacheWitness=await cacheWitness('packed');r.status='STOCK_PACK_VERIFIED';await snap('stock-pack-verified');
}
async function cacheWitness(label){
 const expected=manifest.files.filter(x=>x.offline!==false||x.onDemand==='content'||x.onDemand==='engine:stock');
 const witness=await page.evaluate(async({release,expected,url,label})=>{
  const cacheName='oxce-workshop-release-'+encodeURIComponent(url)+'-'+release;
  const names=await caches.keys();if(!names.includes(cacheName))throw new Error('Exact cache absent');
  const cache=await caches.open(cacheName),marker=await cache.match(new URL('__release_identity__',url));
  const complete=marker?await marker.text():null;
  const keys=(await cache.keys()).map(x=>x.url);
  const keySet=new Set(keys),missing=expected.filter(x=>!keySet.has(new URL(x.url,url).href)).map(x=>x.url);
  // Independently check representative small shell/stock entries by bytes; service
  // worker already validates all materialized files on initial fetch.
  const sorted=expected.filter(x=>x.size>0&&x.size<262144).sort((a,b)=>a.url.localeCompare(b.url));
  const subset={};for(const x of ['release.json','app.mjs','runtime-host.mjs'].map(p=>sorted.find(x=>x.url===p)).filter(Boolean))subset[x.url]=x;
  for(const x of [sorted[0],sorted[Math.floor(sorted.length/2)],sorted.at(-1),sorted.find(x=>x.onDemand==='content'),sorted.find(x=>x.onDemand==='engine:stock')].filter(Boolean))subset[x.url]=x;
  const samples=[];for(const x of Object.values(subset)){const response=await cache.match(new URL(x.url,url));if(!response)continue;
   const bytes=await response.arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   samples.push({url:x.url,bytes:bytes.byteLength,digest,expectedBytes:x.size,expectedDigest:x.sha256});
  }
  return {label,cacheName,complete,keys:keys.length,expectedKeys:expected.length,missing,samples,online:navigator.onLine,controller:navigator.serviceWorker.controller?.state??null};
 },{release:manifest.release,expected,url,label});
 assert.equal(witness.complete,witness.cacheName);
 assert.equal(witness.controller,'activated');assert.equal(witness.missing.length,0);
 assert.ok(witness.samples.length>=3&&witness.samples.every(x=>x.bytes===x.expectedBytes&&x.digest===x.expectedDigest));
 await writeFile(evidence+'/cache-'+label+'.json',JSON.stringify(witness,null,2));return witness;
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
 await installStockOfflinePack();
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
 // WebKit differential: origin transport outage, not simulated device disconnection.
 r.previousDocument=await page.evaluate(()=>{window.__sameTabReloadMarker='pre-offline-reload';return {timeOrigin:performance.timeOrigin,marker:window.__sameTabReloadMarker,online:navigator.onLine,url:location.href}});
 assert.equal(r.previousDocument.online,true);
 const servedAtCut=served;outage=true;server.closeAllConnections();
 let denied=false;try{await fetch(url+'__origin_outage_control__',{cache:'no-store',signal:AbortSignal.timeout(8000)})}catch(e){denied=true;r.originControlError=String(e)}
 assert.ok(denied&&blocked>0);r.originOutage={servedAtCut,blockedAtControl:blocked,negativeControl:'direct Node origin GET transport rejected',navigatorOnline:await page.evaluate(()=>navigator.onLine)};
 assert.equal(r.originOutage.navigatorOnline,true);
 try{r.warmOfflineReleaseSha256=await page.evaluate(async()=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await (await fetch('./release.json')).arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join(''));}catch(e){r.warmOfflineReleaseError=String(e)}
 r.status='ORIGIN_OUTAGE_RELOAD_ATTEMPTED';await snap('warm-offline-before-reload');
 const reload=await page.reload({waitUntil:'domcontentloaded',timeout:120000});
 assert.ok(reload);assert.equal(reload.status(),200);
 r.newDocument=await page.evaluate(()=>({timeOrigin:performance.timeOrigin,marker:window.__sameTabReloadMarker??null,online:navigator.onLine,url:location.href}));
 r.navigation.push({status:reload.status(),fromServiceWorker:reload.fromServiceWorker(),online:r.newDocument.online,sameTabReload:true});
 assert.equal(r.newDocument.online,true);assert.equal(r.newDocument.marker,null);assert.notEqual(r.previousDocument.timeOrigin,r.newDocument.timeOrigin);
 await page.locator('#project-name').filter({hasText:'Signal Frontier'}).waitFor({timeout:60000});
 assert.equal(r.navigation.at(-1).online,true);
 r.status='COLD_DISCONNECTED_ORIGIN_DOCUMENT_OPENED';r.offlineCache=await cacheWitness('offline');assert.equal(r.offlineCache.online,true);await snap('cold-offline-document');
 const offlineRelease=await page.evaluate(async()=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await (await fetch('./release.json')).arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join(''));
 assert.equal(offlineRelease,r.files['release.json'].sha256);r.offlineReleaseSha256=offlineRelease;assert.deepEqual(await rows(id),saved);
 await page.locator('#saved-campaign').selectOption(id);await page.locator('#saved-slot').selectOption(slot);await expect(page.locator('#resume-copy')).toBeEnabled();
 await page.locator('#resume-copy').tap();await page.locator('#start-runtime').waitFor({state:'visible',timeout:90000});const resumedId=await page.locator('#save-id').inputValue();assert.match(resumedId,/^resume-/);
 const copy=await rows(resumedId);assert.equal(copy.length,1);assert.equal(copy[0].name,slot);assert.equal(copy[0].sha256,named.sha256);
 await page.locator('#start-runtime').tap();await expect(page.locator('#log')).toContainText('OpenXcom started successfully!',{timeout:120000});
 await expect(page.locator('#log')).toContainText('Loading last saved game',{timeout:60000});await page.waitForTimeout(2500);await snap('resumed');
 const reopened=await nativeF5(resumedId,'resumed');assert.notEqual(reopened.sha256,named.sha256);assert.deepEqual(reopened.game.bases,game.bases);assert.deepEqual(reopened.game.funds,game.funds);
 assert.deepEqual(await rows(id),saved);r.resumed={id:resumedId,originalUnchanged:true,sha256:reopened.sha256,copy};assert.equal(served,servedAtCut);r.status=r.navigation.at(-1).fromServiceWorker?'PASS_EMULATED_WEBKIT_ORIGIN_OUTAGE_NATIVE_NAMED_SAVE_ROUNDTRIP':'NATIVE_REOPEN_PASS_SW_METADATA_UNCONFIRMED_REVIEW';await snap('reopened-verified');
}catch(e){r.failure=String(e);await snap('failure').catch(()=>{});}
finally{r.originFinal={served,blocked,outage};await writeFile(evidence+'/result.json',JSON.stringify(r,null,2));console.log('FINAL_OFFLINE_NAMED_SAVE_STATUS',r.status,r.failure??'');await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
assert.ok(!r.failure&&r.status==='PASS_EMULATED_WEBKIT_ORIGIN_OUTAGE_NATIVE_NAMED_SAVE_ROUNDTRIP','trial not qualified; retained diagnostic');
