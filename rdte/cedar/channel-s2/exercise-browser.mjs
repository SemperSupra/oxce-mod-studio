// Real browser first-party WebCrypto Ed25519 verification with original M3 Cabins.
// Private signer key is ephemeral Node memory, never committed or uploaded.
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {join,resolve,sep,extname} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
import {canonical} from '../channel-s1/authority.mjs';
const [rootArg,mode,outArg]=process.argv.slice(2);
assert.ok(rootArg&&mode&&outArg);
const root=resolve(rootArg),out=resolve(outArg);await mkdir(out,{recursive:true});
const browserType={chromium,firefox,webkit}[mode];assert.ok(browserType);
const v1=JSON.parse(await readFile(join(root,'v1','producer.json')));
const v2=JSON.parse(await readFile(join(root,'v2','producer.json')));
assert.notEqual(v1.release,v2.release);
const sha=b=>createHash('sha256').update(b).digest('hex');
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const spki=publicKey.export({format:'der',type:'spki'});
const rootDigest=sha(spki);
const expectedEntry={
 v1:sha(await readFile(join(root,'v1','entry.mjs'))),
 v2:sha(await readFile(join(root,'v2','entry.mjs')))
};
const now=Math.floor(Date.now()/1000);
const metadata=(generation,target)=>({
 schema:'cedar.channel-s1/v1',channel:'stable',generation,target,
 release:target==='v1'?v1.release:v2.release,
 blueprintPin:target==='v1'?v1.pin:v2.pin,
 issuedAt:now-30,expiresAt:now+3600
});
const signMeta=meta=>({signed:meta,signature:sign(null,canonical(meta),privateKey).toString('base64')});
const s1=signMeta(metadata(1,'v1')),s2=signMeta(metadata(2,'v2')),
 s3=signMeta(metadata(3,'v1'));
let current=s1,fault=null;
const gateRoot=join(root,'gate');await mkdir(gateRoot,{recursive:true});
const clientSource=await readFile(new URL('./client.mjs',import.meta.url));
await writeFile(join(gateRoot,'client.mjs'),clientSource);
const gateLines=[
 "import {verifyAndSelect} from './client.mjs';",
 "const root=__TRUST_ROOT__;",
 "const label=document.getElementById('result');",
 "try{",
 " const accepted=await verifyAndSelect(root);",
 " window.__CEDAR_S2__={status:'VERIFIED',...accepted};",
 " label.textContent='verified:'+accepted.target+':'+accepted.generation;",
 " location.replace('/'+accepted.target+'/');",
 "}catch(error){",
 " window.__CEDAR_S2__={status:'DENIED',code:error.code??'UNKNOWN'};",
 " label.textContent='denied:'+(error.code??'UNKNOWN');",
 "}"
];
const trustedGate=gateLines.join('\n').replace('__TRUST_ROOT__',JSON.stringify({
 trustedSpkiBase64:spki.toString('base64'),trustedRootSha256:rootDigest,entryDigests:expectedEntry
}));
await writeFile(join(gateRoot,'gate.mjs'),trustedGate+'\n');
await writeFile(join(gateRoot,'index.html'),[
 '<!doctype html><html lang="en"><head><meta charset="utf-8">',
 '<meta name="viewport" content="width=device-width,initial-scale=1">',
 '<title>Cedar S2 signed browser gate</title></head>',
 '<body><main><h1>Cedar signed channel</h1>',
 '<p id="result">checking</p></main>',
 '<script type="module" src="./gate.mjs"></script></body></html>'
].join('\n'));
const csp="default-src 'none'; script-src 'self' blob:; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; object-src 'none'";
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript',
 '.json':'application/json','.css':'text/css'};
const requests=[];
const server=createServer(async(req,res)=>{
 const raw=new URL(req.url,'http://127.0.0.1').pathname;
 if(raw==='/channel.json'){
  const body=fault==='invalidJSON'?Buffer.from('{incomplete'):
   Buffer.from(JSON.stringify(current)+'\n');
  requests.push({path:raw,bodyBytes:body.length,fault});
  res.writeHead(200,{'Content-Type':'application/json','Content-Length':String(body.length),
   'Cache-Control':'no-store','Content-Security-Policy':csp});res.end(body);return;
 }
 let name;
 try{name=decodeURIComponent(raw).replace(/^\//,'');}
 catch{name='../invalid';}
 if(name==='gate/'||name==='v1/'||name==='v2/')name+='index.html';
 const file=resolve(root,name),row={path:name,status:404,bytes:0,fault};
 try{
  if(!file.startsWith(root+sep)||!(await stat(file)).isFile())
   throw Error('Missing/escaped');
  let body=await readFile(file);
  if(name==='v2/entry.mjs'&&fault==='entryCorrupt')
   body=Buffer.concat([body,Buffer.from('\n// manipulated executable\n')]);
  row.status=200;row.bytes=body.length;
  res.writeHead(200,{'Content-Type':mime[extname(name)]??'application/octet-stream',
   'Content-Length':String(body.length),'Content-Security-Policy':csp,
   'Cache-Control':'no-store'});res.end(body);
 }catch{res.writeHead(404,{'Content-Length':'0'});res.end();}
 requests.push(row);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const address='http://127.0.0.1:'+server.address().port+'/';
let browser,report={scope:'CEDAR_S2_REAL_BROWSER_ED25519_RELEASE_GATE',status:'FAIL',
 browser:mode,rootDigest,release1:v1.release,release2:v2.release,
 pin1:v1.pin,pin2:v2.pin,checks:{},requests:[],
 signerPrivateKey:'MEMORY_ONLY',firstFailure:null};
async function gatePage(context,errors){
 const page=await context.newPage();page.on('pageerror',err=>errors.push(String(err)));
 await page.goto(address+'gate/',{waitUntil:'load'});
 for(let i=0;i<200;i++){
  const path=new URL(page.url()).pathname;
  const text=await page.locator('#result').textContent().catch(()=>null);
  if(path==='/gate/'&&text?.startsWith('denied:'))
   return {page,status:'DENIED',code:text.slice(7)};
  if((path==='/v1/'||path==='/v2/')&&text?.startsWith('active:')){
   const actual=await page.evaluate(()=>({
    release:window.__CEDAR_RUNNING__.release,shim:window.__CEDAR_RUNNING__.shimSha256,
    profile:window.__CEDAR_RUNNING__.profile}));
   return {page,status:'ACTIVE',path,actual};
  }
  await page.waitForTimeout(100);
 }
 throw Error('Browser gate timed out: '+page.url());
}
const checkDenied=async(context,errors,code)=>{
 const seen=await gatePage(context,errors);
 assert.equal(seen.status,'DENIED',JSON.stringify(seen));
 assert.equal(seen.code,code);
 return seen.page;
};
try{
 browser=await browserType.launch({headless:true,
  args:mode==='chromium'?['--disable-dev-shm-usage']:[]});
 report.browserVersion=browser.version();
 const context=await browser.newContext({viewport:{width:1280,height:800},
  serviceWorkers:'block'});
 const errors=[],pages=[];
 const original=await gatePage(context,errors);pages.push(original.page);
 assert.equal(original.status,'ACTIVE');assert.equal(original.path,'/v1/');
 assert.equal(original.actual.release,v1.release);
 const original2=await gatePage(context,errors);pages.push(original2.page);
 assert.equal(original2.status,'ACTIVE');assert.equal(original2.actual.release,v1.release);
 report.checks.pinnedBrowserKeyAdmitsSignedV1=true;
 report.checks.twoOldClientsStable=true;
 const otherKey=generateKeyPairSync('ed25519');
 current={...s2,signature:sign(null,canonical(s2.signed),
   otherKey.privateKey).toString('base64')};
 pages.push(await checkDenied(context,errors,'SIGNATURE'));
 report.checks.wrongSignerRejectedInBrowser=true;
 current={...s2,signed:{...s2.signed,target:'v1'}};
 pages.push(await checkDenied(context,errors,'SIGNATURE'));
 report.checks.changedSignedMetadataRejectedInBrowser=true;
 current=signMeta({...metadata(2,'v2'),issuedAt:now-150,expiresAt:now-1});
 pages.push(await checkDenied(context,errors,'EXPIRED'));
 report.checks.expiredPublisherMetadataRejected=true;
 current=signMeta({...metadata(2,'v2'),issuedAt:now+360,expiresAt:now+840});
 pages.push(await checkDenied(context,errors,'FUTURE'));
 report.checks.futurePublisherMetadataRejected=true;
 current=signMeta({...metadata(2,'v2'),blueprintPin:'0'.repeat(64)});
 pages.push(await checkDenied(context,errors,'BLUEPRINT_PIN'));
 report.checks.signedButWrongCabinPinRejected=true;
 current=s2;fault='entryCorrupt';
 try{pages.push(await checkDenied(context,errors,'ENTRY_PIN'));}
 finally{fault=null;}
 report.checks.tamperedEntrypointRejected=true;
 current=s2;fault='invalidJSON';
 try{pages.push(await checkDenied(context,errors,'SCHEMA'));}
 finally{fault=null;}
 report.checks.malformedChannelRefused=true;
 current=s2;
 const latest=await gatePage(context,errors);pages.push(latest.page);
 assert.equal(latest.status,'ACTIVE');assert.equal(latest.path,'/v2/');
 assert.equal(latest.actual.release,v2.release);
 assert.notEqual(latest.actual.shim,original.actual.shim);
 assert.equal(await original.page.evaluate(()=>window.__CEDAR_RUNNING__.release),v1.release);
 report.checks.newClientAdmitsVerifiedV2=true;
 current=s1;
 pages.push(await checkDenied(context,errors,'ROLLBACK'));
 report.checks.oldSignedGenerationCannotReplay=true;
 current=s3;
 const rolledBack=await gatePage(context,errors);pages.push(rolledBack.page);
 assert.equal(rolledBack.status,'ACTIVE');assert.equal(rolledBack.actual.release,v1.release);
 assert.equal(await latest.page.evaluate(()=>window.__CEDAR_RUNNING__.release),v2.release);
 report.checks.signedHigherGenerationRollbackAllowed=true;
 current=signMeta(metadata(3,'v2'));
 pages.push(await checkDenied(context,errors,'MIXMATCH'));
 report.checks.sameGenerationDifferentReleaseRefused=true;
 for(const p of pages){
  const active=await p.evaluate(()=>window.__CEDAR_RUNNING__?.release??null);
  if(active){
   const closed=await p.evaluate(async()=>window.__CEDAR_RUNNING__.close());
   assert.equal(closed.state,'released');
  }
 }
 report.checks.allActiveLeavesDisposed=true;
 assert.deepEqual(errors,[]);
 report.checks.zeroPageErrors=true;
 await original.page.screenshot({path:join(out,'old-browser.png'),fullPage:true});
 await latest.page.screenshot({path:join(out,'new-browser.png'),fullPage:true});
 await rolledBack.page.screenshot({path:join(out,'rollback-browser.png'),fullPage:true});
 report.status='PASS';await context.close();
}catch(err){report.firstFailure=String(err);throw err;}
finally{
 report.requests=requests;
 await writeFile(join(out,'actual-browser-signature.json'),JSON.stringify(report,null,2)+'\n');
 if(browser)await browser.close();
 server.closeAllConnections();await new Promise(ok=>server.close(ok));
}
console.log(JSON.stringify({scope:report.scope,browser:mode,status:report.status,
 checks:Object.keys(report.checks).length,requests:requests.length,
 rootFingerprint:rootDigest,firstFailure:report.firstFailure}));
