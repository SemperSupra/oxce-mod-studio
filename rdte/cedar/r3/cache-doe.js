// Evidence-only CacheStorage/IndexedDB experiment; not the production worker.
const check=(v,m)=>{if(!v)throw Error(m)};
const sha=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
const db=()=>new Promise((ok,no)=>{
 const r=indexedDB.open('cedar-r3-doe',1);
 r.onupgradeneeded=()=>r.result.createObjectStore('state');
 r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
});
async function active(){
 const d=await db();
 try{return await new Promise((ok,no)=>{const r=d.transaction('state').objectStore('state').get('active');r.onsuccess=()=>ok(r.result??null);r.onerror=()=>no(r.error);});}finally{d.close()}
}
async function activate(expected,next,abort=false){
 const d=await db();
 try{return await new Promise((ok,no)=>{
  const t=d.transaction('state','readwrite'),s=t.objectStore('state'),r=s.get('active');let refused=false;
  r.onsuccess=()=>{if((r.result??null)!==expected){refused=true;t.abort();return}
    const put=s.put(next,'active');put.onsuccess=()=>{if(abort)t.abort()};
  };
  t.oncomplete=()=>ok({committed:true,refused:false});
  t.onabort=()=>ok({committed:false,refused});
  t.onerror=()=>no(t.error);
 });}finally{d.close()}
}
function key(strategy,f){
 const encoded=f.url.split('/').map(encodeURIComponent).join('/');
 return new URL('/objects/'+(strategy==='digest'?f.sha256:encoded+'/'+f.sha256),location.origin).href;
}
async function verified(r,f){
 check(r&&r.ok,'missing object '+f.url);
 const b=await r.arrayBuffer();
 check(b.byteLength===f.size&&await sha(b)===f.sha256,'integrity '+f.url);
 return b;
}
async function stage(strategy,label,files,priority=null){
 const c=await caches.open('cedar-r3-'+strategy);
 let fetched=0,bytes=0,reused=0;
 const order=priority?[...files.filter(f=>f.url===priority),...files.filter(f=>f.url!==priority)]:files;
 for(const f of order){
  const k=key(strategy,f),old=await c.match(k);
  if(old){await verified(old,f);reused++;continue}
  const url='/payload/'+label+'/'+f.url.split('/').map(encodeURIComponent).join('/');
  const r=await fetch(url,{cache:'no-store',redirect:'error',credentials:'omit'});
  const b=await verified(r,f);
  await c.put(k,new Response(b));fetched++;bytes+=b.byteLength;
 }
 return {fetched,bytes,reused};
}
async function readAll(strategy,files){
 const c=await caches.open('cedar-r3-'+strategy);
 for(const f of files)await verified(await c.match(key(strategy,f)),f);
 return files.length;
}
async function inventory(strategy){
 const c=await caches.open('cedar-r3-'+strategy);let bytes=0;
 const keys=await c.keys();
 for(const k of keys)bytes+=(await (await c.match(k)).arrayBuffer()).byteLength;
 return {objects:keys.length,logicalPayloadBytes:bytes};
}
window.doe={active,activate,stage,readAll,inventory};
