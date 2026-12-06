// Real browser qualification for Cedar B0 browser-only bootstrap and shim selection.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {join,resolve,sep,extname} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
const [rootArg,mode,outArg]=process.argv.slice(2);
assert.ok(rootArg&&mode&&outArg,'Usage: browser-matrix.mjs SITE chromium|firefox|webkit|msedge EVIDENCE');
const root=resolve(rootArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const browserType={chromium,firefox,webkit,msedge:chromium}[mode];assert.ok(browserType);
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript',
 '.json':'application/json','.css':'text/css'};
const requests=[];
let fault=null;
const server=createServer(async(req,res)=>{
 const raw=new URL(req.url,'http://127.0.0.1').pathname;
 let name;
 try{name=decodeURIComponent(raw).replace(/^\//,'')||'index.html';}catch{name='../bad';}
 const path=resolve(root,name),row={path:name,status:404,size:0,fault:fault?.mode??null};
 const csp="default-src 'none'; script-src 'self' blob:; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; object-src 'none'";
 try{
  if(!path.startsWith(root+sep)||!(await stat(path)).isFile())throw Error('Missing/escaped');
  let bytes=await readFile(path);
  if(fault?.target===name&&fault.mode==='corrupt'){
   bytes=Buffer.from(bytes);bytes[0]^=1;
  }
  row.status=200;row.size=bytes.length;
  res.writeHead(200,{'Content-Type':mime[extname(name)]??'application/octet-stream',
   'Content-Length':String(bytes.length),'Content-Security-Policy':csp,
   'Cache-Control':'no-store'});
  res.end(bytes);
 }catch{res.writeHead(404,{'Content-Length':'0','Cache-Control':'no-store'});res.end();}
 requests.push(row);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/';
let browser,report={scope:'ACTUAL_CEDAR_BROWSER_SHIM_SELECTION_R0',browser:mode,
 status:'FAIL',runs:[],firstFailure:null,requests:[]};
async function awaitStatus(page){
 for(let i=0;i<100;i++){
  const result=await page.locator('#result').textContent();
  if(result?.startsWith('active:')||result?.startsWith('failed:'))return result;
  await page.waitForTimeout(200);
 }
 throw Error('Bootstrap status timed out');
}
try{
 browser=await browserType.launch(mode==='msedge'?{channel:'msedge',headless:true}:
  {headless:true,args:mode==='chromium'?['--disable-dev-shm-usage']:[]});
 report.browserVersion=browser.version();
 const cases=[
  {name:'desktop',width:1280,height:800,touch:false},
  {name:'phone-portrait-emulated',width:390,height:844,touch:true},
  {name:'phone-landscape-emulated',width:844,height:390,touch:true},
  {name:'tablet-emulated',width:820,height:1180,touch:true}
 ];
 for(const item of cases){
  const row={...item,status:'FAIL',controls:{}};
  report.runs.push(row);
  const ctx=await browser.newContext({viewport:{width:item.width,height:item.height},
   hasTouch:item.touch,deviceScaleFactor:1,serviceWorkers:'block'});
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(url,{waitUntil:'load'});
  const observed=await awaitStatus(page);
  const expected='browser.'+(item.touch?'touch':'desktop');
  assert.equal(observed,'active:'+expected);
  const info=await page.evaluate(()=>{
   const current=window.__CEDAR_RUNNING__;
   return {profile:current.profile,host:current.observed.host,secure:current.observed.secureContext,
    pin:window.__CEDAR_TEST__.pin,sha:current.shimSha256,events:window.__CEDAR_EVENTS__??[]};
  });
  assert.equal(info.profile,expected);
  assert.equal(info.secure,true);
  assert.equal(info.host.includes('touch'),item.touch);
  assert.equal(info.events[0],'activate:'+expected);
  row.actual={profile:info.profile,secure:info.secure,capabilities:info.host,shimSha256:info.sha};
  const baseline=requests.length;
  const badPin=await page.evaluate(async ()=>{
   try{await window.__CEDAR_TEST__.bootstrap({pin:'0'.repeat(64)});return 'incorrect-success';}
   catch(e){return String(e);}
  });
  assert.match(badPin,/BLUEPRINT_PIN_MISMATCH/);row.controls.wrongPin=true;
  assert.ok(requests.length-baseline<=1);
  const denied=await page.evaluate(async ()=>{
   try{await window.__CEDAR_TEST__.bootstrap({
     pin:window.__CEDAR_TEST__.pin,profile:'browser.diagnostic'});return 'incorrect-success';}
   catch(e){return String(e);}
  });
  assert.match(denied,/profile|PROFILE|ADMISSION/i);
  row.controls.unadmittedDiagnostic=true;
  if(!item.touch){
   const mismatch=await page.evaluate(async ()=>{
    try{await window.__CEDAR_TEST__.bootstrap({
      pin:window.__CEDAR_TEST__.pin,profile:'browser.touch'});return {code:'INCORRECT_SUCCESS'};}
    catch(e){return {code:e.code??null,message:String(e)};}
   });
   assert.equal(mismatch.code,'CAPABILITY');
   row.controls.unavailableTouch=true;
  }
  const debug=await page.evaluate(async ()=>{
   const x=await window.__CEDAR_TEST__.bootstrap({
    pin:window.__CEDAR_TEST__.pin,profile:'browser.diagnostic',diagnostic:true});
   const profile=x.profile;const closed=await x.close();
   return {profile,closed,events:[...(window.__CEDAR_EVENTS__??[])]};
  });
  assert.equal(debug.profile,'browser.diagnostic');
  assert.equal(debug.closed.state,'released');
  assert.ok(debug.events.includes('dispose:browser.diagnostic'));
  row.controls.explicitReadOnlyDiagnostic=true;
  fault={mode:'corrupt',target:'shims/'+(item.touch?'touch':'desktop')+'.mjs'};
  try{
   const corrupt=await page.evaluate(async ()=>{
    try{await window.__CEDAR_TEST__.bootstrap({pin:window.__CEDAR_TEST__.pin});
     return 'incorrect-success';}
    catch(e){return String(e);}
   });
   assert.match(corrupt,/SHIM_DIGEST_OR_SIZE_MISMATCH/);
   row.controls.corruptShimRefused=true;
  }finally{fault=null;}
  const before=await page.evaluate(()=>[...(window.__CEDAR_EVENTS__??[])]);
  const closed=await page.evaluate(async ()=>window.__CEDAR_RUNNING__.close());
  assert.equal(closed.state,'released');
  const after=await page.evaluate(()=>[...(window.__CEDAR_EVENTS__??[])]);
  assert.equal(after.length,before.length+1);
  assert.equal(after.at(-1),'dispose:'+expected);
  row.controls.verifiedShimDisposal=true;
  assert.deepEqual(errors,[]);row.controls.zeroPageErrors=true;
  await page.screenshot({path:join(out,item.name+'.png'),fullPage:true});
  row.status='PASS';await ctx.close();
 }
 const unknown=await fetch(url+'shims/not-a-module.mjs');
 assert.equal(unknown.status,404);
 report.status='PASS';
}catch(error){
 report.firstFailure=String(error);throw error;
}finally{
 report.requests=requests;
 await writeFile(join(out,'browser-matrix.json'),JSON.stringify(report,null,2)+'\n');
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
console.log(JSON.stringify({scope:report.scope,browser:mode,version:report.browserVersion,
 status:report.status,cases:report.runs.length,controls:report.runs.map(r=>r.controls)}));
