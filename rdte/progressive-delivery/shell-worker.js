/* SPDX-License-Identifier: GPL-3.0-or-later
 * Isolated worker: shell/authoring snapshot first, verified runtime objects on demand.
 * This is a comparison candidate, not an accepted production updater.
 */
const RELEASE_ID='__RELEASE_ID__';
const BOOT=__BOOT_MANIFEST__;
const scope=self.registration.scope;
// Registration scopes on one origin share CacheStorage. A failed sibling install
// must never remove another application's verified release (PR52 regression).
const NAME='oxce-progressive-r2-'+encodeURIComponent(scope)+'-'+RELEASE_ID;
const internal=new URL('__r1_manifest__',scope).href;
const MAX_INDEX_BYTES=32*1024*1024;
const pending=new Map();
const fail=message=>{throw new Error(message);};
async function digest(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}
async function boundedBytes(response,limit){
  if(!response?.ok||!response.body)fail('Release response unavailable');
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      if(size+value.byteLength>limit)fail('Release response exceeds size bound');
      chunks.push(value);size+=value.byteLength;
    }
  }catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes;
}
function urlFor(path){
  if(typeof path!=='string'||path.length>1024||path.split('/').some(p=>!p||p==='.'||p==='..'||/[\\%?#\u0000-\u001f]/u.test(p)))fail('Invalid release path');
  const url=new URL(path.split('/').map(encodeURIComponent).join('/'),scope);
  if(url.origin!==self.location.origin||!url.href.startsWith(scope))fail('Release path escaped scope');
  return url.href;
}
async function index(manifest){
  if(manifest.format!=='oxce-workshop/precache/v1'||manifest.release!==RELEASE_ID||!Array.isArray(manifest.files)||manifest.files.length>20000||
     await digest(new TextEncoder().encode(JSON.stringify(manifest.files)))!==RELEASE_ID)fail('Release manifest digest mismatch');
  const byURL=new Map();
  for(const entry of manifest.files){
    const url=urlFor(entry.url);
    if(byURL.has(url)||url===internal||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>512*1024*1024||!/^[a-f0-9]{64}$/.test(entry.sha256))fail('Invalid release object');
    byURL.set(url,entry);
  }
  return byURL;
}
async function verified(response,entry){
  const bytes=await boundedBytes(response,entry.size);
  if(bytes.byteLength!==entry.size||await digest(bytes)!==entry.sha256)fail('Release object integrity failed: '+entry.url);
  // Consume the original stream before caching. Cloning and then cancelling just
  // one tee branch can leave the other branch buffering an unbounded response.
  const headers=new Headers(response.headers);
  headers.delete('content-encoding');headers.set('content-length',String(bytes.byteLength));
  return new Response(bytes,{status:response.status,statusText:response.statusText,headers});
}
async function getObject(cache,url,entry){
  const existing=await cache.match(url);
  if(existing){try{return await verified(existing,entry);}catch{await cache.delete(url);}}
  const old=pending.get(url);
  if(old){await old;return verified(await cache.match(url),entry);}
  const transfer=(async()=>{
    const r=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-store'});
    await cache.put(url,await verified(r,entry));
  })();
  pending.set(url,transfer);
  try{await transfer;}finally{pending.delete(url);}
  return verified(await cache.match(url),entry);
}
let indexMemo,indexTransfer;
async function readIndex(response){
  const bytes=await boundedBytes(response,MAX_INDEX_BYTES),rawDigest=await digest(bytes);
  if(indexMemo?.rawDigest===rawDigest)return {bytes,byURL:indexMemo.byURL};
  const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  const byURL=await index(manifest);
  indexMemo={rawDigest,byURL};
  return {bytes,byURL};
}
function indexResponse(bytes){return new Response(bytes,{headers:{'content-type':'application/json'}});}
async function fetchIndex(){
  return readIndex(await fetch(new URL('precache.json',scope),{credentials:'omit',redirect:'error',cache:'no-store'}));
}
async function loadIndex(cache){
  // Consult actual cache custody on every request. An in-memory map cannot prove
  // that evicted or modified metadata still exists, even before a worker restart.
  const existing=await cache.match(internal);
  if(existing){
    try{return (await readIndex(existing)).byURL;}catch{await cache.delete(internal);}
  }
  if(indexTransfer)return indexTransfer;
  const transfer=(async()=>{
    // Recovery remains pinned to this worker's release. A newer or tampered
    // origin manifest cannot silently change an already-controlled application.
    const {bytes,byURL}=await fetchIndex();
    await cache.put(internal,indexResponse(bytes));
    return byURL;
  })();
  indexTransfer=transfer;
  try{return await transfer;}finally{if(indexTransfer===transfer)indexTransfer=null;}
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const existed=await caches.has(NAME);
  const cache=await caches.open(NAME);
  try{
    const {bytes,byURL}=await fetchIndex();
    for(const path of BOOT){const url=urlFor(path),entry=byURL.get(url);if(!entry)fail('Boot file is not in release manifest');await getObject(cache,url,entry);}
    await cache.put(internal,indexResponse(bytes));
  }catch(e){if(!existed)await caches.delete(NAME);throw e;}
})()));
// No skipWaiting and no deleting old release caches in this experiment.
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const r=event.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==self.location.origin||!u.href.startsWith(scope)||u.search||u.hash)return;
  event.respondWith((async()=>{
    const cache=await caches.open(NAME),byURL=await loadIndex(cache);
    const url=r.mode==='navigate'&&u.href===scope?urlFor('index.html'):u.href;
    const entry=byURL.get(url);
    if(!entry)return fetch(r); // never persist unlisted requests
    return getObject(cache,url,entry);
  })());
});

