/* SPDX-License-Identifier: GPL-3.0-or-later
 * R1 isolated worker: shell/authoring snapshot first, verified runtime objects on demand.
 * This is a comparison candidate, not an accepted production updater.
 */
const RELEASE_ID='__RELEASE_ID__';
const BOOT=__BOOT_MANIFEST__;
const NAME='oxce-progressive-r1-'+RELEASE_ID;
const scope=self.registration.scope;
const internal=new URL('__r1_manifest__',scope).href;
const pending=new Map();
const fail=message=>{throw new Error(message);};
async function digest(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}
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
  if(!response?.ok){await response?.body?.cancel().catch(()=>{});return null;}
  const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding');
  // Fetch exposes decoded bytes. Encoded Content-Length cannot bound that stream.
  if((!encoding||encoding.toLowerCase()==='identity')&&length!==null&&
     (!/^[0-9]+$/.test(length)||Number(length)!==entry.size)){
    await response.body?.cancel().catch(()=>{});return null;
  }
  const bytes=new Uint8Array(entry.size);let used=0;
  if(response.body){
    const reader=response.body.getReader();
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;
        if(used+value.byteLength>bytes.byteLength){await reader.cancel();return null;}
        bytes.set(value,used);used+=value.byteLength;
      }
    }catch(error){await reader.cancel().catch(()=>{});throw error;}
    finally{reader.releaseLock();}
  }
  if(used!==entry.size||await digest(bytes)!==entry.sha256)return null;
  // Consume the original stream, never an unread clone/tee. Reconstruct only
  // verified bytes and normalize transport headers after possible decoding.
  const headers=new Headers(response.headers);
  headers.delete('content-encoding');headers.set('content-length',String(used));
  return new Response(response.body?bytes:null,{status:response.status,statusText:response.statusText,headers});
}
async function getObject(cache,url,entry){
  const existing=await cache.match(url);
  const cached=existing&&await verified(existing,entry);
  if(cached)return cached;
  if(existing)await cache.delete(url);
  const old=pending.get(url);
  if(old){await old;const stored=await cache.match(url),checked=stored&&await verified(stored,entry);if(!checked)fail('Cache transaction lost');return checked;}
  const transfer=(async()=>{
    const r=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-store'});
    const checked=await verified(r,entry);
    if(!checked)fail('Release object integrity failed: '+entry.url);
    await cache.put(url,checked);
  })();
  pending.set(url,transfer);
  try{await transfer;}finally{pending.delete(url);}
  const stored=await cache.match(url),checked=stored&&await verified(stored,entry);
  if(!checked)fail('Cache transaction lost');
  return checked;
}
let indexPromise;
async function loadIndex(cache){
  if(!indexPromise)indexPromise=(async()=>{const r=await cache.match(internal);if(!r)fail('Release index missing');return index(await r.json());})();
  try{return await indexPromise;}catch(e){indexPromise=null;throw e;}
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(NAME);
  try{
    const r=await fetch(new URL('precache.json',scope),{credentials:'omit',redirect:'error',cache:'no-store'});
    if(!r.ok)fail('Release manifest missing');
    const manifest=await r.json(),byURL=await index(manifest);
    for(const path of BOOT){const url=urlFor(path),entry=byURL.get(url);if(!entry)fail('Boot file is not in release manifest');await getObject(cache,url,entry);}
    await cache.put(internal,new Response(JSON.stringify(manifest),{headers:{'content-type':'application/json'}}));
  }catch(e){await caches.delete(NAME);throw e;}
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
