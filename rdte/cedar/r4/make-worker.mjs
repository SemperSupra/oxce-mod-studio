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
  const replacement=String.raw
