// Cedar S1 experimental release authority: real M3 releases, real browser clients,
// wrong signature/expired/replay/clock/corrupt target and crash-journal recovery.
// Private Ed25519 key is ephemeral, in-memory only, NEVER serialized or uploaded.
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,lstat,stat,rm} from 'node:fs/promises';
import {join,resolve,sep,extname} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
import {canonical,trustDigest,verifyEnvelope,verifyCabin,prepare,commit,
 getActive,recover,ERROR} from './authority.mjs';
const [sitesArg,channelArg,mode,evidenceArg]=process.argv.slice(2);
assert.ok(sitesArg&&channelArg&&mode&&evidenceArg);
const root=resolve(sitesArg),channelRoot=resolve(channelArg),out=resolve(evidenceArg);
await mkdir(out,{recursive:true});
const browserType={chromium,firefox,webkit}[mode];assert.ok(browserType);
const v1=JSON.parse(await readFile(join(root,'v1','producer.json')));
const v2=JSON.parse(await readFile(join(root,'v2','producer.json')));
assert.notEqual(v1.release,v2.release);
assert.equal(v2.parentRelease,v1.release);
const now=Date.parse('2026-12-06T11:00:00Z')/1000; // deterministic independent clock input
const validUntil=now+3600;
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const publicPem=publicKey.export({format:'pem',type:'spki'});
const publicRootDigest=trustDigest(publicPem);
const options={publicKey:publicPem,trustedRootDigest:publicRootDigest,now};
const signMeta=m=>({signed:m,signature:sign(null,canonical(m),privateKey).toString('base64')});
const makeMeta=(generation,target)=>({
 schema:'cedar.channel-s1/v1',channel:'stable',generation,target,
 release:target==='v1'?v1.release:v2.release,
 blueprintPin:target==='v1'?v1.pin:v2.pin,
 issuedAt:now-60,expiresAt:validUntil
});
const s1=signMeta(makeMeta(1,'v1'));
const s2=signMeta(makeMeta(2,'v2'));
const s3=signMeta(makeMeta(3,'v1'));
const controls={};
const report={scope:'CEDAR_S1_SIGNED_CHANNEL_REAL_BROWSER_AND_JOURNAL',
 browser:mode,status:'FAIL',rootFingerprint:publicRootDigest,
 release1:v1.release,release2:v2.release,pin1:v1.pin,pin2:v2.pin,
 controls,requests:[],firstFailure:null,
 trustedSigningKey:'EPHEMERAL_PRIVATE_KEY_NEVER_PERSISTED',
 productionTrust:'NOT_TUF_NO_ROOT_ROTATION_NO_SIGNED_TIMESTAMP'};
let server,browser;
const requestRows=[],mime={'.html':'text/html','.mjs':'text/javascript',
 '.js':'text/javascript','.json':'application/json','.css':'text/css'};
const csp="default-src 'none'; script-src 'self' blob:; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; object-src 'none'";
async function signedActive(){
 const active=await getActive(channelRoot,options);
 assert.ok(active&&['v1','v2'].includes(active.target));
 return active;
}
const failAs=async (promise,code)=>assert.rejects(promise,error=>error.code===code,
 'Expected structured channel rejection: '+code);
async function waitActive(page){
 for(let attempt=0;attempt<120;attempt++){
  const result=await page.locator('#result').textContent();
  if(result?.startsWith('active:')||result?.startsWith('failed:'))return result;
  await page.waitForTimeout(100);
 }
 throw Error('Browser did not finish signed channel release bootstrap');
}
async function status(page){
 return page.evaluate(()=>({
  profile:window.__CEDAR_RUNNING__?.profile??null,
  release:window.__CEDAR_RUNNING__?.release??null,
  pin:window.__CEDAR_TEST__?.pin??null,
  shim:window.__CEDAR_RUNNING__?.shimSha256??null,
  url:location.pathname
 }));
}
try{
 // Before any state mutation, evaluate signed authenticity/clock/sequence controls.
 const alternate=generateKeyPairSync('ed25519');
 const incorrectKey={...s1,signature:sign(null,canonical(s1.signed),
   alternate.privateKey).toString('base64')};
 await failAs(Promise.resolve().then(()=>verifyEnvelope(incorrectKey,options)),
  ERROR.badSignature);
 controls.unauthorizedSignerRefused=true;
 await failAs(Promise.resolve().then(()=>verifyEnvelope(s1,{
  ...options,trustedRootDigest:'0'.repeat(64)})),ERROR.badRoot);
 controls.wrongTrustRootRefused=true;
 const modified={...s1,signed:{...s1.signed,target:'v2'}};
 await failAs(Promise.resolve().then(()=>verifyEnvelope(modified,options)),
  ERROR.badSignature);
 controls.signedContentMutationRefused=true;
 const expired=signMeta({...makeMeta(1,'v1'),issuedAt:now-200,expiresAt:now-1});
 await failAs(Promise.resolve().then(()=>verifyEnvelope(expired,options)),ERROR.expired);
 controls.expiredMetadataRefused=true;
 const issuedLater=signMeta({...makeMeta(1,'v1'),issuedAt:now+301,expiresAt:now+901});
 await failAs(Promise.resolve().then(()=>verifyEnvelope(issuedLater,options)),ERROR.future);
 controls.futureMetadataRefused=true;
 const candidate=await verifyCabin(root,s1.signed);
 assert.equal(candidate.verifiedArtifacts,11);
 const initial=await prepare(channelRoot,root,s1,options);
 assert.equal(initial.from,0);assert.equal(initial.to,1);
 const committed=await commit(channelRoot,root,options);
 assert.equal(committed.generation,1);
 controls.initialSignedReleaseAdmission=true;
 // Only signed and revalidated locally committed targets are exposed via stable.
 server=createServer(async(req,res)=>{
  const raw=new URL(req.url,'http://127.0.0.1').pathname;
  if(raw==='/stable'||raw==='/stable/'){
   try{
    const active=await signedActive();
    requestRows.push({kind:'channel',target:active.target,generation:active.generation});
    res.writeHead(302,{Location:'/'+active.target+'/','Cache-Control':'no-store'});
    res.end();
   }catch(error){res.writeHead(503,{'Content-Length':'0'});res.end();}
   return;
  }
  let name;
  try{name=decodeURIComponent(raw).replace(/^\//,'');}
  catch{name='../invalid-escape';}
  if(name==='v1/'||name==='v2/')name+='index.html';
  const file=resolve(root,name),row={kind:'static',path:name,status:404,bytes:0};
  try{
   if(!file.startsWith(root+sep)||!(await stat(file)).isFile())
    throw Error('Missing/escaped');
   const bytes=await readFile(file);
   row.status=200;row.bytes=bytes.length;
   res.writeHead(200,{'Content-Type':mime[extname(name)]??'application/octet-stream',
    'Content-Length':String(bytes.length),'Content-Security-Policy':csp,'Cache-Control':'no-store'});
   res.end(bytes);
  }catch{res.writeHead(404,{'Content-Length':'0'});res.end();}
  requestRows.push(row);
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const address='http://127.0.0.1:'+server.address().port+'/';
 browser=await browserType.launch({headless:true,
  args:mode==='chromium'?['--disable-dev-shm-usage']:[]});
 report.browserVersion=browser.version();
 const context=await browser.newContext({viewport:{width:1280,height:800},
  serviceWorkers:'block'});
 const pages=[],errors=[];
 const page=async()=>{
  const p=await context.newPage();pages.push(p);
  p.on('pageerror',error=>errors.push(String(error)));return p;
 };
 const go=async p=>{
  await p.goto(address+'stable',{waitUntil:'load'});
  return waitActive(p);
 };
 const old1=await page(),old2=await page();
 assert.equal(await go(old1),'active:browser.desktop');
 assert.equal(await go(old2),'active:browser.desktop');
 assert.equal((await status(old1)).release,v1.release);
 assert.equal((await status(old2)).release,v1.release);
 controls.twoOldSignedClientsPinned=true;
 // Malicious attempts and later rollback must leave active sequence unchanged.
 await failAs(prepare(channelRoot,root,s1,options),ERROR.stale);
 controls.replayedSignedMetadataRefused=true;
 const artifact=join(root,'v2','shims','desktop.mjs');
 const original=await readFile(artifact),tampered=Buffer.from(original);tampered[0]^=1;
 await writeFile(artifact,tampered);
 try{
  await failAs(prepare(channelRoot,root,s2,options),ERROR.missing);
 }finally{await writeFile(artifact,original);}
 assert.equal((await signedActive()).generation,1);
 controls.corruptNextReleaseRefusedBeforeStage=true;
 // Durable state is not mutated if activation fails BEFORE the pointer swap.
 await prepare(channelRoot,root,s2,options);
 await assert.rejects(commit(channelRoot,root,options,{fault:'before-pointer'}),
  /INJECTED_INTERRUPTION_BEFORE_POINTER_COMMIT/);
 assert.equal((await signedActive()).generation,1);
 const res1=await recover(channelRoot,root,options);
 assert.equal(res1.disposition,'DISCARDED_PRE_ACTIVATION_STAGE');
 assert.equal((await status(old1)).release,v1.release);
 controls.preCommitInterruptionKeepsOld=true;
 // Repeat exact signed channel sequence from independently admitted publisher.
 await prepare(channelRoot,root,s2,options);
 await assert.rejects(commit(channelRoot,root,options,{fault:'after-pointer'}),
  /INJECTED_INTERRUPTION_AFTER_POINTER_COMMIT/);
 assert.equal((await signedActive()).generation,2);
 const res2=await recover(channelRoot,root,options);
 assert.equal(res2.disposition,'CONFIRMED_COMMITTED_POINTER');
 assert.equal((await status(old1)).release,v1.release);
 assert.equal((await status(old2)).release,v1.release);
 controls.postCommitInterruptionReconciled=true;
 const newer=await page();
 assert.equal(await go(newer),'active:browser.desktop');
 assert.equal((await status(newer)).release,v2.release);
 assert.notEqual((await status(newer)).shim,(await status(old1)).shim);
 controls.newClientSelectsSignedNewRelease=true;
 // Signed higher-generation rollback is allowed; metadata replay is NOT.
 await prepare(channelRoot,root,s3,options);
 await commit(channelRoot,root,options);
 assert.equal((await signedActive()).generation,3);
 const rolledBack=await page();
 assert.equal(await go(rolledBack),'active:browser.desktop');
 assert.equal((await status(rolledBack)).release,v1.release);
 assert.equal((await status(old1)).release,v1.release);
 assert.equal((await status(newer)).release,v2.release);
 controls.separatelySignedMonotonicRollback=true;
 await failAs(prepare(channelRoot,root,s2,options),ERROR.stale);
 controls.oldValidSignatureCannotReverseNewerGeneration=true;
 // The current.json reference is itself a signed envelope; unsigned tampering
 // cannot redirect new clients even when local state is writable.
 const activeFile=join(channelRoot,'active.json');
 const signedState=await readFile(activeFile);
 const forged=JSON.parse(signedState);
 forged.envelope.signed.target='v2';
 await writeFile(activeFile,JSON.stringify(forged)+'\n');
 try{await failAs(getActive(channelRoot,options),ERROR.badSignature);}
 finally{await writeFile(activeFile,signedState);}
 controls.tamperedActivePointerRejected=true;
 for(const p of pages){
  const before=await status(p);
  if(before.release){
   const closed=await p.evaluate(async()=>window.__CEDAR_RUNNING__.close());
   assert.equal(closed.state,'released');
  }
 }
 controls.allActiveLeavesDisposed=true;
 assert.deepEqual(errors,[]);
 controls.zeroBrowserPageErrors=true;
 await old1.screenshot({path:join(out,'old-client.png'),fullPage:true});
 await newer.screenshot({path:join(out,'upgraded-client.png'),fullPage:true});
 await rolledBack.screenshot({path:join(out,'rollback-client.png'),fullPage:true});
 report.status='PASS';
 await context.close();
}catch(error){report.firstFailure=String(error);throw error;}
finally{
 report.requests=requestRows;
 report.finalState=await getActive(channelRoot,options).then(a=>a?{
  generation:a.generation,target:a.target,release:a.release,
  blueprintPin:a.blueprintPin}:null).catch(error=>({readError:String(error)}));
 await writeFile(join(out,'signed-channel.json'),JSON.stringify(report,null,2)+'\n');
 if(browser)await browser.close();
 if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
}
console.log(JSON.stringify({scope:report.scope,browser:mode,status:report.status,
 rootFingerprint:report.rootFingerprint,checks:Object.keys(controls).length,
 requests:requestRows.length,firstFailure:report.firstFailure}));
