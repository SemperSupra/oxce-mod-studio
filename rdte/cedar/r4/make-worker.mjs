// Cedar R4 — deterministic build-only transform of the exact R2 progressive
// worker. No build tooling is emitted into the CDRE runtime payload.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const EXPECTED_BLOB='a34ef1133363f6788cf4415d7dd76359a0e3d4ef';
const gitBlob=bytes=>createHash('sha1').update('blob '+Buffer.byteLength(bytes)+'\0').update(bytes).digest('hex');
function replaceOnce(source,before,after){
  assert.equal(source.split(before).length,2,'Unexpected worker source: '+before.slice(0,120));
  return source.replace(before,after);
}
export function digestWorkerTemplate(source){
  assert.equal(gitBlob(source),EXPECTED_BLOB,'Wrong progressive-worker base; review actual upstream before composition');
  source=replaceOnce(source,"const NAME='oxce-progressive-r2-'+encodeURIComponent(scope)+'-'+RELEASE_ID;",
    "const NAME='oxce-cdre-digest-r4-'+encodeURIComponent(scope)+'-'+RELEASE_ID;");
  source=replaceOnce(source,"const MAX_INDEX_BYTES=32*1024*1024;",
    "const MAX_INDEX_BYTES=32*1024*1024;\n"+
    "const OBJECT_PREFIX=new URL('__objects__/',scope).href;\n"+
    "const objectURL=entry=>OBJECT_PREFIX+entry.sha256;\n"+
    "// Identity remains scope+release. Do not share stores with other scopes or admitted releases.");
  source=replaceOnce(source,"if(byURL.has(url)||url===internal||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>512*1024*1024||!/^[a-f0-9]{64}$/.test(entry.sha256))fail('Invalid release object');",
    "if(byURL.has(url)||url===internal||url.startsWith(OBJECT_PREFIX)||"+
    "!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>512*1024*1024||"+
    "!/^[a-f0-9]{64}$/.test(entry.sha256)||"+
    "typeof entry.mediaType!=='string'||!/^[-a-z0-9.+]+\\/[-a-z0-9.+]+$/.test(entry.mediaType))fail('Invalid release object');");
  const start=source.indexOf('async function verified(response,entry){');
  const end=source.indexOf('let indexMemo,indexTransfer;',start);
  assert.ok(start>0&&end>start,'Original verified object path absent');
  const replacement="\nconst TRANSPORT_HEADERS=new Set(['content-length','content-type','cache-control','date','server','connection','keep-alive','last-modified']);\nasync function checkedBytes(response,entry,network=false){\n  if(!response?.ok||response.status!==200||!response.body)fail('Release response unavailable');\n  if(network){\n    // Strict qualification envelope: original localhost origin response headers.\n    // Unknown security/authorization headers must not disappear during synthesis.\n    for(const [name] of response.headers)if(!TRANSPORT_HEADERS.has(name))fail('Unqualified origin response header: '+name);\n    const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();\n    // The pinned Blueprint MIME is canonical across static HTTP origins.\n    // Observed server MIME labels (e.g. YAML) may differ without changing bytes.\n    if(!type||!/^[-a-z0-9.+]+\\/[-a-z0-9.+]+$/.test(type))fail('Invalid origin MIME');\n    if(response.headers.get('cache-control')!=='no-store')fail('Origin cache policy differs');\n    const declared=response.headers.get('content-length');\n    if(declared!==null&&Number(declared)!==entry.size)fail('Origin response length differs');\n  }\n  const bytes=await boundedBytes(response,entry.size);\n  if(bytes.byteLength!==entry.size||await digest(bytes)!==entry.sha256)\n    fail('Release object integrity failed: '+entry.url);\n  return bytes;\n}\nfunction checkedResponse(bytes,entry){\n  // The same verified content may be referenced by paths with different types.\n  // Never reuse another path's headers or source URL identity.\n  return new Response(bytes,{status:200,headers:{\n    'content-type':entry.mediaType,\n    'content-length':String(bytes.byteLength),\n    'cache-control':'no-store'\n  }});\n}\nasync function getObject(cache,url,entry){\n  const key=objectURL(entry),existing=await cache.match(key);\n  if(existing){\n    try{return checkedResponse(await checkedBytes(existing,entry),entry);}\n    catch{await cache.delete(key);}\n  }\n  const old=pending.get(key);\n  if(old){await old;return checkedResponse(await checkedBytes(await cache.match(key),entry),entry);}\n  const transfer=(async()=>{\n    const r=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-store'});\n    const bytes=await checkedBytes(r,entry,true);\n    await cache.put(key,new Response(bytes,{status:200,headers:{\n      'content-type':'application/octet-stream',\n      'content-length':String(bytes.byteLength)\n    }}));\n  })();\n  pending.set(key,transfer);\n  try{await transfer;}finally{pending.delete(key);}\n  return checkedResponse(await checkedBytes(await cache.match(key),entry),entry);\n}\n";
  source=source.slice(0,start)+replacement+source.slice(end);
  assert.equal((source.match(/getObject\(/g)??[]).length,3);
  return source;
}
