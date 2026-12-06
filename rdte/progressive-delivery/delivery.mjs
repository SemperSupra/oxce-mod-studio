// SPDX-License-Identifier: GPL-3.0-or-later
// Independent acquisition experiment. Does not interpret rules or run OXCE.
const HEX=/^[0-9a-f]{64}$/;
const BASIC=Uint8Array.of(0,97,115,109,1,0,0,0);
const SIMD=Uint8Array.of(...BASIC,1,5,1,96,0,1,123,3,2,1,0,10,22,1,20,0,253,12,...Array(16).fill(0),11);
const MAX=512*1024*1024;
function requireValue(ok,code,message){if(!ok)throw Object.assign(new Error(message),{code});}
export function observe(env=globalThis){
  const check=fn=>{try{return !!fn();}catch{return false;}};
  const wasm=check(()=>env.WebAssembly.validate(BASIC));
  const simd=wasm&&check(()=>env.WebAssembly.validate(SIMD));
  const shared=wasm&&env.crossOriginIsolated===true&&typeof env.Worker==='function'&&
    check(()=>new env.WebAssembly.Memory({initial:1,maximum:1,shared:true}).buffer instanceof env.SharedArrayBuffer);
  return Object.freeze({schema:1,wasm,simd,sharedMemoryCandidate:shared,
    saveData:env.navigator?.connection?.saveData===true,
    online:env.navigator?.onLine!==false});
}
export function chooseEngine(engines,variant,observed){
  requireValue(Array.isArray(engines)&&['stock','modlab'].includes(variant),'ENGINE','Explicit engine variant required');
  // Manifest order is the producer's preference order. Only explicitly qualified entries are eligible.
  const selected=engines.find(e=>e.variant===variant&&e.qualified===true&&Array.isArray(e.requires)&&
    e.requires.includes('wasm')&&e.requires.every(key=>['wasm','simd','sharedMemoryCandidate'].includes(key)&&observed[key]===true));
  requireValue(selected,'ENGINE','No qualified compatible engine; do not silently substitute another runtime');
  return selected;
}
function identity(entry){
  requireValue(entry&&HEX.test(entry.sha256)&&Number.isSafeInteger(entry.size)&&entry.size>=0&&entry.size<=MAX,'IDENTITY','Invalid object identity');
  requireValue(typeof entry.url==='string'&&entry.url.length<=1024&&
    entry.url.split('/').every(p=>/^[A-Za-z0-9_.-]+$/.test(p)&&p!=='.'&&p!=='..'),'PATH','Unsafe object URL');
  return {url:entry.url,sha256:entry.sha256,size:entry.size};
}
// The publisher must enumerate the full existing host closure, including all source
// verification inputs, staged data, receipt, selected engine and its common resources.
// Never infer that a runtime file is optional from its extension or pathname.
export function planDelivery(manifest,{phase,engine,verified=new Set(),budget=MAX,residentBudget=MAX}){
  requireValue(manifest?.schema===1&&['shell','prepare','studio'].includes(phase),'PLAN','Unsupported manifest or phase');
  requireValue(Number.isSafeInteger(budget)&&budget>=0,'BUDGET','Invalid transfer budget');
  requireValue(Number.isSafeInteger(residentBudget)&&residentBudget>=0,'BUDGET','Invalid resident budget');
  const required=[manifest.shell];
  if(phase==='prepare'){
    requireValue(engine&&manifest.engines.includes(engine),'ENGINE','Engine must be an admitted manifest entry');
    required.push(manifest.game,engine.files);
  }
  if(phase==='studio')required.push(manifest.authoring);
  const byHash=new Map(), byURL=new Map();
  for(const group of required){
    requireValue(Array.isArray(group)&&group.length>0&&group.length<=20000,'CLOSURE','Required closure missing');
    for(const raw of group){
      const entry=identity(raw),old=byHash.get(entry.sha256),prior=byURL.get(entry.url);
      requireValue(!old||old.size===entry.size,'IDENTITY','Conflicting digest sizes');
      requireValue(!prior||prior===entry.sha256,'IDENTITY','Conflicting URL digests');
      byURL.set(entry.url,entry.sha256);
      if(!old)byHash.set(entry.sha256,entry);
    }
  }
  const objects=[...byHash.values()].map(Object.freeze);
  const residentBytes=objects.reduce((n,e)=>n+e.size,0);
  requireValue(Number.isSafeInteger(residentBytes)&&residentBytes<=residentBudget,'BUDGET','Required closure exceeds resident object budget');
  const missing=objects.filter(e=>!verified.has(e.sha256));
  const transferBytes=missing.reduce((n,e)=>n+e.size,0);
  requireValue(Number.isSafeInteger(transferBytes)&&transferBytes<=budget,'BUDGET','Required closure exceeds transfer budget');
  return Object.freeze({phase,objects:Object.freeze(objects),missing:Object.freeze(missing),transferBytes,budget,residentBytes,residentBudget});
}
export async function verifyBytes(entry,bytes){
  identity(entry);
  requireValue(bytes instanceof Uint8Array&&bytes.byteLength===entry.size,'SIZE','Object length mismatch');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  requireValue(hash===entry.sha256,'HASH','Object digest mismatch');
  return bytes;
}
export async function fetchVerified(entry,base,{signal}={}){
  identity(entry);
  const root=new URL(base),url=new URL(entry.url,root);
  requireValue(['https:','http:'].includes(root.protocol)&&!root.username&&!root.password&&!root.search&&!root.hash&&root.pathname.endsWith('/')&&url.origin===root.origin&&url.href.startsWith(root.href),'PATH','Object outside admitted origin');
  const response=await fetch(url,{credentials:'omit',redirect:'error',signal,cache:'no-store'});
  requireValue(response.ok&&response.body,'HTTP','Object unavailable');
  const reader=response.body.getReader(),out=new Uint8Array(entry.size);let used=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;
      requireValue(used+value.byteLength<=out.length,'SIZE','Response exceeds declared size');
      out.set(value,used);used+=value.byteLength;
    }
  }catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
  requireValue(used===entry.size,'SIZE','Truncated response');
  return verifyBytes(entry,out);
}
// A cache hint never authorizes activation: cached bytes are checked again.
// A failed closure never returns a launchable result; verified partial objects can be reused.
export async function acquire(plan,base,{readCached=async()=>null,writeCached=async()=>{},online=true,signal,concurrency=1}={}){
  requireValue(Number.isSafeInteger(concurrency)&&concurrency>=1&&concurrency<=8,'CONCURRENCY','Expected 1–8 acquisition workers');
  requireValue(Number.isSafeInteger(plan.budget)&&plan.budget>=0&&Number.isSafeInteger(plan.residentBudget)&&plan.residentBudget>=0,'BUDGET','Missing acquisition budgets');
  const resident=plan.objects.reduce((n,e)=>n+identity(e).size,0);
  requireValue(Number.isSafeInteger(resident)&&resident<=plan.residentBudget,'BUDGET','Required closure exceeds resident object budget');
  const controller=new AbortController();
  const abort=()=>controller.abort(signal?.reason);
  if(signal?.aborted)abort();
  signal?.addEventListener('abort',abort,{once:true});
  const check=()=>controller.signal.throwIfAborted();
  const results=new Array(plan.objects.length);
  let next=0,reserved=0,firstFailure=null;
  try{
    check();
    const workers=Array.from({length:Math.min(concurrency,plan.objects.length)},async()=>{
      try{
        while(next<plan.objects.length){
          check();
          const i=next++,entry=plan.objects[i];
          let bytes=await readCached(entry.sha256);
          check();
          if(bytes!==null&&bytes!==undefined){try{bytes=await verifyBytes(entry,bytes);}catch{bytes=null;}}
          check();
          if(bytes===null||bytes===undefined){
            requireValue(online,'OFFLINE','Required verified object is absent');
            // Synchronous reservation across workers: corrupt or missing cache hints
            // cannot silently expand the admitted declared-payload transfer budget.
            requireValue(reserved+entry.size<=plan.budget,'BUDGET','Actual missing objects exceed transfer budget');
            reserved+=entry.size;
            bytes=await fetchVerified(entry,base,{signal:controller.signal});
            check();
            await writeCached(entry.sha256,bytes.slice());
          }
          check();
          results[i]=bytes;
        }
      }catch(error){if(!firstFailure){firstFailure=error;controller.abort(error);}}
    });
    await Promise.all(workers);
    if(firstFailure)throw firstFailure;
    check();
    return new Map(plan.objects.map((entry,i)=>[entry.sha256,results[i]]));
  }finally{signal?.removeEventListener('abort',abort);}
}
