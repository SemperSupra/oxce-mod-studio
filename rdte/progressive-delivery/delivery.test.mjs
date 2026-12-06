// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {observe,chooseEngine,planDelivery,acquire,fetchVerified} from './delivery.mjs';
function object(url,bytes){const body=Uint8Array.from(bytes);return {entry:{url,size:body.length,sha256:createHash('sha256').update(body).digest('hex')},body};}
const shell=object('shell.js',[1,2]),game=object('game.bin',[3,4,5,6]),stock=object('stock.wasm',[0,97,115,109,1,0,0,0]),modlab=object('modlab.wasm',[7,8,9]),studio=object('studio.js',[10,11,12,13,14]);
const scalar={variant:'stock',qualified:true,requires:['wasm'],files:[stock.entry]};
const enhanced={variant:'stock',qualified:true,requires:['wasm','sharedMemoryCandidate'],files:[modlab.entry]};
const debug={variant:'modlab',qualified:true,requires:['wasm'],files:[modlab.entry]};
const manifest={schema:1,shell:[shell.entry],game:[game.entry],engines:[enhanced,scalar,debug],authoring:[studio.entry]};
async function serve(t,override={}){
  const requests=[],files=Object.fromEntries([shell,game,stock,modlab,studio].map(o=>['/'+o.entry.url,o.body]));
  const server=createServer((req,res)=>{requests.push(req.url);const body=Object.hasOwn(override,req.url)?override[req.url]:files[req.url];if(!body){res.writeHead(404);res.end();return;}res.end(body);});
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
  return {base:'http://127.0.0.1:'+server.address().port+'/',requests};
}
test('real WASM feature probes; no threads without cross-origin isolation',()=>{
  const r=observe();assert.equal(r.wasm,true);assert.equal(r.simd,true);assert.equal(r.sharedMemoryCandidate,false);
  assert.equal(chooseEngine(manifest.engines,'stock',r),scalar);
  assert.throws(()=>chooseEngine(manifest.engines,'stock',{wasm:false}),{code:'ENGINE'});
  assert.throws(()=>chooseEngine([{...scalar,qualified:false}],'stock',r),{code:'ENGINE'});
});
test('cold shell transfers no game, engine, debugger or studio bytes; real HTTP then selected stock closure',async t=>{
  const {base,requests}=await serve(t),cache=new Map();
  const io={readCached:async h=>cache.get(h),writeCached:async(h,b)=>cache.set(h,b)};
  const cold=planDelivery(manifest,{phase:'shell'});
  assert.equal(cold.transferBytes,2);await acquire(cold,base,io);assert.deepEqual(requests,['/shell.js']);
  const play=planDelivery(manifest,{phase:'prepare',engine:scalar,verified:new Set(cache.keys())});
  assert.equal(play.transferBytes,12);const ready=await acquire(play,base,io);
  assert.deepEqual(requests,['/shell.js','/game.bin','/stock.wasm']);assert.equal(ready.size,3);
  assert.equal(WebAssembly.validate(ready.get(stock.entry.sha256)),true);
  const warm=planDelivery(manifest,{phase:'prepare',engine:scalar,verified:new Set(cache.keys())});
  assert.equal(warm.transferBytes,0);await acquire(warm,base,{...io,online:false});assert.equal(requests.length,3);
  console.log(JSON.stringify({fixture:'measured HTTP',shellBytes:2,prepareAdditionalBytes:12,unusedBytes:8,offlineAdditionalBytes:0,requests}));
});
test('cache corruption refuses offline launch; cache hints do not authorize bytes',async t=>{
  const {base,requests}=await serve(t),plan=planDelivery(manifest,{phase:'prepare',engine:scalar});
  await assert.rejects(acquire(plan,base,{online:false,readCached:async()=>new Uint8Array([0])}),{code:'OFFLINE'});
  assert.deepEqual(requests,[]);
});
test('same-sized corruption, oversize and truncated transport refuse activation',async t=>{
  const {base}=await serve(t,{'/game.bin':new Uint8Array([0,0,0,0]),'/shell.js':new Uint8Array([1,2,3]),'/stock.wasm':new Uint8Array([0])});
  await assert.rejects(fetchVerified(game.entry,base),{code:'HASH'});
  await assert.rejects(fetchVerified(shell.entry,base),{code:'SIZE'});
  await assert.rejects(fetchVerified(stock.entry,base),{code:'SIZE'});
});
test('dedup, conflicting identities, path escape, incomplete closure, transfer budgets',()=>{
  const x={...manifest,game:[game.entry,{...shell.entry,url:'other.js'}]};
  assert.equal(planDelivery(x,{phase:'prepare',engine:scalar}).transferBytes,14);
  assert.throws(()=>planDelivery({...manifest,game:[game.entry,{...game.entry,size:5}]},{phase:'prepare',engine:scalar}),{code:'IDENTITY'});
  assert.throws(()=>planDelivery({...manifest,game:[{...game.entry,url:'../escape'}]},{phase:'prepare',engine:scalar}),{code:'PATH'});
  assert.throws(()=>planDelivery({...manifest,game:[]},{phase:'prepare',engine:scalar}),{code:'CLOSURE'});
  assert.throws(()=>planDelivery(manifest,{phase:'prepare',engine:scalar,budget:13}),{code:'BUDGET'});
  assert.throws(()=>planDelivery(manifest,{phase:'prepare',engine:{...scalar}}),{code:'ENGINE'});
});

test('actual missing objects cannot spend beyond budget even with optimistic cache hints',async t=>{
  const {base,requests}=await serve(t);
  const plan=planDelivery(manifest,{phase:'prepare',engine:scalar,verified:new Set([shell.entry.sha256,game.entry.sha256,stock.entry.sha256]),budget:2});
  assert.equal(plan.transferBytes,0);
  await assert.rejects(acquire(plan,base,{readCached:async()=>new Uint8Array([0]),concurrency:3}),{code:'BUDGET'});
  assert.ok(requests.every(x=>x==='/shell.js'));
});
test('resident object budget includes valid cached bytes and plan is immutable',()=>{
  assert.throws(()=>planDelivery(manifest,{phase:'prepare',engine:scalar,verified:new Set([shell.entry.sha256,game.entry.sha256,stock.entry.sha256]),residentBudget:13}),{code:'BUDGET'});
  const p=planDelivery(manifest,{phase:'prepare',engine:scalar,residentBudget:14});
  assert.equal(p.residentBytes,14);assert.throws(()=>p.objects.push(game.entry),TypeError);assert.throws(()=>p.objects[0].size=99,TypeError);
});
test('cancel before any reads, and during cache lookup, never returns a launchable closure',async t=>{
  const {base,requests}=await serve(t),p=planDelivery(manifest,{phase:'shell'});
  const a=new AbortController();a.abort();
  let reads=0;
  await assert.rejects(acquire(p,base,{signal:a.signal,readCached:async()=>{reads++;return shell.body;}}),{name:'AbortError'});
  assert.equal(reads,0);
  const b=new AbortController();
  await assert.rejects(acquire(p,base,{signal:b.signal,readCached:async()=>{b.abort();return shell.body;}}),{name:'AbortError'});
  assert.deepEqual(requests,[]);
});
test('bounded parallel HTTP succeeds and preserves plan order',async t=>{
  let active=0,peak=0;const requests=[];
  const files=Object.fromEntries([shell,game,stock].map(o=>['/'+o.entry.url,o.body]));
  const server=createServer((req,res)=>{requests.push(req.url);active++;peak=Math.max(peak,active);setTimeout(()=>{active--;res.end(files[req.url]);},40);});
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const p=planDelivery(manifest,{phase:'prepare',engine:scalar});
  const actual=await acquire(p,'http://127.0.0.1:'+server.address().port+'/',{concurrency:2});
  assert.equal(peak,2);assert.equal(requests.length,3);assert.deepEqual([...actual.keys()],p.objects.map(o=>o.sha256));
});
test('parallel first integrity failure aborts remaining work and never publishes partial closure',async t=>{
  const {base}=await serve(t,{'/game.bin':new Uint8Array([0,0,0,0])});
  const p=planDelivery(manifest,{phase:'prepare',engine:scalar});
  await assert.rejects(acquire(p,base,{concurrency:2}),{code:'HASH'});
  await assert.rejects(acquire(p,base,{concurrency:9}),{code:'CONCURRENCY'});
});
