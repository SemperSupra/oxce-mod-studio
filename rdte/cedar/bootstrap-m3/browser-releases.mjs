// Real browser lifecycle DOE on two verified M2-derived Cabin releases.
// A lab /stable redirect is NOT a signed release channel or production updater.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {join,resolve,sep,extname} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
const [rootArg,mode,outArg]=process.argv.slice(2);
assert.ok(rootArg&&mode&&outArg,'Usage: browser-releases.mjs STAGED_ROOT BROWSER EVIDENCE');
const root=resolve(rootArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const browserType={chromium,firefox,webkit}[mode];assert.ok(browserType);
const v1=JSON.parse(await readFile(join(root,'v1','producer.json')));
const v2=JSON.parse(await readFile(join(root,'v2','producer.json')));
assert.notEqual(v1.release,v2.release);
assert.equal(v2.parentRelease,v1.release);
assert.equal(v2.parentPin,v1.pin);
const requests=[],csp="default-src 'none'; script-src 'self' blob:; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; object-src 'none'";
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript',
 '.json':'application/json','.css':'text/css'};
let channel='v1',fault=null;
const server=createServer(async(req,res)=>{
 const raw=new URL(req.url,'http://127.0.0.1').pathname;
 if(raw==='/stable'||raw==='/stable/'){
  requests.push({path:raw,status:302,bodyBytes:0,channel});
  res.writeHead(302,{Location:'/'+channel+'/','Cache-Control':'no-store'});res.end();return;
 }
 let name;
 try{name=decodeURIComponent(raw).replace(/^\//,'');}
 catch{name='../invalid-escape';}
 if(name==='v1/'||name==='v2/')name+='index.html';
 const file=resolve(root,name),row={path:name,status:404,bodyBytes:0,fault:fault?.mode??null};
 try{
  if(!file.startsWith(root+sep)||!(await stat(file)).isFile())throw Error('Missing/escaped');
  let body=await readFile(file);
  if(fault?.target===name&&fault.mode==='corrupt'){
   body=Buffer.from(body);body[0]^=1;
  }
  row.status=200;row.bodyBytes=body.length;
  res.writeHead(200,{'Content-Type':mime[extname(name)]??'application/octet-stream',
   'Content-Length':String(body.length),'Content-Security-Policy':csp,
   'Cache-Control':'no-store'});
  res.end(body);
 }catch{res.writeHead(404,{'Content-Length':'0','Cache-Control':'no-store'});res.end();}
 requests.push(row);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const address='http://127.0.0.1:'+server.address().port+'/';
let browserInstance;
const report={scope:'ACTUAL_M3_TWO_RELEASE_BROWSER_TRANSACTION',
 browser:mode,status:'FAIL',release1:v1.release,release2:v2.release,
 pin1:v1.pin,pin2:v2.pin,checks:{},requests:[],firstFailure:null};
async function awaitStatus(page){
 for(let i=0;i<120;i++){
  const text=await page.locator('#result').textContent();
  if(text?.startsWith('active:')||text?.startsWith('failed:'))return text;
  await page.waitForTimeout(100);
 }
 throw Error('Timed out waiting for actual shim activation');
}
async function open(page,path){
 await page.goto(address+path,{waitUntil:'load'});
 return await awaitStatus(page);
}
async function snapshot(page){
 return page.evaluate(()=>({
  profile:window.__CEDAR_RUNNING__?.profile??null,
  release:window.__CEDAR_RUNNING__?.release??null,
  sha256:window.__CEDAR_RUNNING__?.shimSha256??null,
  currentUrl:location.pathname,
  error:document.querySelector('#result')?.textContent??null
 }));
}
try{
 browserInstance=await browserType.launch({headless:true,
  args:mode==='chromium'?['--disable-dev-shm-usage']:[]});
 report.browserVersion=browserInstance.version();
 const context=await browserInstance.newContext({
  viewport:{width:1280,height:800},serviceWorkers:'block'});
 const pages=[],errors=[];
 const newPage=async()=>{const p=await context.newPage();pages.push(p);
  p.on('pageerror',e=>errors.push(String(e)));return p;};
 const old1=await newPage(),old2=await newPage();
 assert.equal(await open(old1,'v1/'),'active:browser.desktop');
 assert.equal(await open(old2,'v1/'),'active:browser.desktop');
 const oldSnapshot=await snapshot(old1);
 assert.equal(oldSnapshot.release,v1.release);
 assert.equal((await snapshot(old2)).release,v1.release);
 report.checks.twoOldClientsPinned=true;
 const failed=await newPage();
 fault={mode:'corrupt',target:'v2/shims/desktop.mjs'};
 try{
  const result=await open(failed,'v2/');
  assert.match(result,/SHIM_DIGEST_OR_SIZE_MISMATCH/);
  assert.equal((await snapshot(failed)).release,null);
 }finally{fault=null;}
 assert.equal((await snapshot(old1)).release,v1.release);
 assert.equal((await snapshot(old2)).release,v1.release);
 report.checks.corruptNewReleaseRefusedWithoutBreakingOld=true;
 const corruptManifest=await newPage();
 fault={mode:'corrupt',target:'v2/blueprint.json'};
 try{
  const result=await open(corruptManifest,'v2/');
  assert.match(result,/BLUEPRINT_PIN_MISMATCH/);
  assert.equal((await snapshot(corruptManifest)).release,null);
 }finally{fault=null;}
 assert.equal((await snapshot(old1)).release,v1.release);
 report.checks.corruptNewBlueprintRefused=true;
 const staged=await newPage();
 assert.equal(await open(staged,'v2/'),'active:browser.desktop');
 const stagedState=await snapshot(staged);
 assert.equal(stagedState.release,v2.release);
 assert.notEqual(stagedState.sha256,oldSnapshot.sha256);
 assert.equal((await snapshot(old1)).release,v1.release);
 report.checks.stagedNewReleaseIndependentOfOldClients=true;
 // Explicitly test the mutable test-channel pointer. It does NOT authorize
 // release identities. All code remains subject to each entry's pinned Blueprint.
 const selectedOld=await newPage();
 channel='v1';assert.equal(await open(selectedOld,'stable'),'active:browser.desktop');
 assert.equal((await snapshot(selectedOld)).release,v1.release);
 const selectedNew=await newPage();
 channel='v2';assert.equal(await open(selectedNew,'stable'),'active:browser.desktop');
 assert.equal((await snapshot(selectedNew)).release,v2.release);
 assert.equal((await snapshot(old2)).release,v1.release);
 const selectedRolledBack=await newPage();
 channel='v1';assert.equal(await open(selectedRolledBack,'stable'),'active:browser.desktop');
 assert.equal((await snapshot(selectedRolledBack)).release,v1.release);
 assert.equal((await snapshot(staged)).release,v2.release);
 report.checks.explicitTestChannelPromotionAndRollback=true;
 for(const p of pages){
  const before=await snapshot(p);
  if(before.release){
   const closed=await p.evaluate(async()=>window.__CEDAR_RUNNING__.close());
   assert.equal(closed.state,'released');
  }
 }
 report.checks.allActiveLeavesDisposed=true;
 assert.deepEqual(errors,[]);
 report.checks.noPageErrors=true;
 await old1.screenshot({path:join(out,'old-release.png'),fullPage:true});
 await staged.screenshot({path:join(out,'new-release.png'),fullPage:true});
 report.status='PASS';await context.close();
}catch(e){report.firstFailure=String(e);throw e;}
finally{
 report.requests=requests;
 await writeFile(join(out,'actual-two-releases.json'),JSON.stringify(report,null,2)+'\n');
 if(browserInstance)await browserInstance.close();
 await new Promise(ok=>server.close(ok));
}
console.log(JSON.stringify({scope:report.scope,browser:mode,status:report.status,
 version:report.browserVersion,checks:report.checks,requestCount:requests.length}));
