// SPDX-License-Identifier: GPL-3.0-or-later
// Real Chromium capability/CacheStorage/HTTP observation, synthetic content only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const mod=await readFile(new URL('./delivery.mjs',import.meta.url));
const object=(url,bytes)=>{const body=Buffer.from(bytes);return {entry:{url,size:body.length,sha256:createHash('sha256').update(body).digest('hex')},body};};
const shell=object('fixture/shell.txt',[1,2]),game=object('fixture/game.bin',[3,4,5,6]),
  scalar=object('fixture/stock-base.wasm',[0,97,115,109,1,0,0,0]),
  enhanced=object('fixture/stock-candidate.wasm',[0,97,115,109,1,0,0,0,0,2,1,120]),
  debug=object('fixture/debug.wasm',[7,8,9]),studio=object('fixture/studio.js',[10,11,12,13,14]);
const all=[shell,game,scalar,enhanced,debug,studio],files=new Map(all.map(x=>['/'+x.entry.url,x.body]));
const manifest={schema:1,shell:[shell.entry],game:[game.entry],authoring:[studio.entry],engines:[
  {variant:'stock',qualified:true,requires:['wasm','sharedMemoryCandidate'],files:[enhanced.entry]},
  {variant:'stock',qualified:true,requires:['wasm'],files:[scalar.entry]},
  {variant:'modlab',qualified:true,requires:['wasm'],files:[debug.entry]}
]};
// The qualification flags refer to synthetic fixture candidates, never to an OXCE build.
const html='<!doctype html><meta charset="utf-8"><title>Acquisition test</title><script type="module">\n'+
"import {observe,chooseEngine,planDelivery,acquire} from '/delivery.mjs';\n"+
"const manifest="+JSON.stringify(manifest)+";\n"+
`async function run(){
  const observed=observe(),cache=await caches.open('fixture-verified');
  const key=h=>new URL('/verified/'+h,location.origin).href;
  const io={readCached:async h=>{const r=await cache.match(key(h));return r?new Uint8Array(await r.arrayBuffer()):null;},
    writeCached:async(h,b)=>cache.put(key(h),new Response(b))};
  const cold=planDelivery(manifest,{phase:'shell'});
  await acquire(cold,location.origin+'/',io);
  const engine=chooseEngine(manifest.engines,'stock',observed);
  const prepare=planDelivery(manifest,{phase:'prepare',engine,verified:new Set([manifest.shell[0].sha256])});
  const ready=await acquire(prepare,location.origin+'/',io);
  const instance=await WebAssembly.instantiate(ready.get(engine.files[0].sha256));
  const warm=planDelivery(manifest,{phase:'prepare',engine,verified:new Set(ready.keys())});
  await acquire(warm,location.origin+'/',{...io,online:false});
  await cache.put(key(manifest.shell[0].sha256),new Response(new Uint8Array(manifest.shell[0].size)));
  let corruptCode=null;
  try{await acquire(warm,location.origin+'/',{...io,online:false});}catch(e){corruptCode=e.code;}
  return {observed,isolated:crossOriginIsolated,selected:engine.files[0].url,instantiated:instance.instance instanceof WebAssembly.Instance,
    coldBytes:cold.transferBytes,prepareBytes:prepare.transferBytes,warmBytes:warm.transferBytes,corruptCode};
}
let report;
try{report=await run();}catch(e){report={error:String(e),stack:e.stack};}
await fetch('/receipt',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(report)});
</script>`;
async function browserCase(isolated){
  const requests=[];let deliver;const report=new Promise(resolve=>{deliver=resolve;});
  const server=createServer((req,res)=>{
    if(isolated){res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');}
    res.setHeader('Cache-Control','no-store');
    if(req.url==='/'&&req.method==='GET'){res.setHeader('Content-Type','text/html');return res.end(html);}
    if(req.url==='/delivery.mjs'){res.setHeader('Content-Type','text/javascript');return res.end(mod);}
    if(files.has(req.url)){requests.push(req.url);return res.end(files.get(req.url));}
    if(req.url==='/receipt'&&req.method==='POST'){
      let data='';req.setEncoding('utf8');req.on('data',s=>{data+=s;if(data.length>100000)req.destroy();});
      req.on('end',()=>{try{deliver(JSON.parse(data));res.end('ok');}catch{res.writeHead(400);res.end();}});return;
    }
    res.writeHead(404);res.end();
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const profile=await mkdtemp(join(tmpdir(),'oxce-acquisition-'));
  const child=spawn(process.env.CHROME||'google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'http://127.0.0.1:'+server.address().port+'/'],{stdio:['ignore','ignore','pipe']});
  let stderr='',timer;
  child.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-4000);});
  const exited=new Promise((_,reject)=>{child.once('error',reject);child.once('exit',code=>reject(new Error('Browser exited '+code+' '+stderr)));});
  try{
    const r=await Promise.race([report,exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Browser receipt timeout '+stderr)),30000);})]);
    assert.ok(!r.error,JSON.stringify(r));assert.equal(r.isolated,isolated);assert.equal(r.observed.wasm,true);
    assert.equal(r.observed.sharedMemoryCandidate,isolated);assert.equal(r.instantiated,true);assert.equal(r.corruptCode,'OFFLINE');
    const chosen=isolated?enhanced:scalar;
    assert.equal(r.selected,chosen.entry.url);assert.equal(r.coldBytes,shell.entry.size);
    assert.equal(r.prepareBytes,game.entry.size+chosen.entry.size);assert.equal(r.warmBytes,0);
    assert.deepEqual(requests,['/'+shell.entry.url,'/'+game.entry.url,'/'+chosen.entry.url]);
    console.log(JSON.stringify({fixture:'actual Chromium HTTP + CacheStorage',...r,requests}));
  }finally{clearTimeout(timer);child.kill();server.closeAllConnections();server.close();await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{});}
}
await browserCase(false);
await browserCase(true);
