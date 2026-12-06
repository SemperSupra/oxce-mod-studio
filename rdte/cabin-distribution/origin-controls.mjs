// Real retained Cabin controls; no product mutation or synthetic engine.
import assert from 'node:assert/strict';
import { createServer,request } from 'node:http';
import { readFile,writeFile,rename,mkdir,copyFile,rm,lstat } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { openDistribution,sha } from './store.mjs';
import { createCabinHandler,cabinPath } from './origin.mjs';
const [root,pin,evidence]=process.argv.slice(2);
const work=resolve(root),out=resolve(evidence);
await mkdir(out,{recursive:true});
const blueprint=join(work,'blueprint.json'),store=join(work,'store');
await assert.rejects(openDistribution(blueprint,'0'.repeat(64),store),/Blueprint pin mismatch/);
const distribution=await openDistribution(blueprint,pin,store);
const refs=distribution.plan.artifacts,byPath=new Map(refs.map(f=>[f.url,f]));
const aliases=new Map();
for(const f of refs){const group=aliases.get(f.sha256)??[];group.push(f);aliases.set(f.sha256,group);}
const [first,second]=[...aliases.values()].find(group=>group.length>1&&group[0].size>0);
const encoded=f=>'/'+f.url.split('/').map(encodeURIComponent).join('/');
const rows=[];const server=createServer(createCabinHandler(distribution,{observe:r=>rows.push(r)}));
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const port=server.address().port,base='http://127.0.0.1:'+port;
function rawRequest(path,method='GET'){
  return new Promise((ok,no)=>{const req=request({hostname:'127.0.0.1',port,path,method},res=>{
    const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>ok({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
  });req.on('error',no);req.end();});
}
const report={scope:'ACTUAL_RETAINED_CABIN_ORIGIN_CONTROLS',status:'FAIL',controls:{wrongPin:true}};
try{
  const a=await rawRequest(encoded(first)),b=await rawRequest(encoded(second));
  assert.equal(a.status,200);assert.equal(b.status,200);
  assert.equal(sha(a.bytes),first.sha256);assert.deepEqual(a.bytes,b.bytes);
  assert.equal(Number(a.headers['content-length']),first.size);
  report.controls.aliases={digest:first.sha256,paths:[first.url,second.url],bytes:first.size};
  const head=await rawRequest(encoded(first),'HEAD');
  assert.equal(head.status,200);assert.equal(head.bytes.length,0);assert.equal(Number(head.headers['content-length']),first.size);
  report.controls.head=true;
  const shell=await rawRequest('/?mode=play');
  assert.equal(shell.status,200);assert.equal(sha(shell.bytes),byPath.get('index.html').sha256);
  report.controls.queryAlias=true;
  for(const path of ['/../index.html','/%2e%2e/index.html','/x%2findex.html','/%zz','/not-in-blueprint']){
    const result=await rawRequest(path);assert.equal(result.status,404,path);assert.equal(result.bytes.length,0);
  }
  assert.equal((await rawRequest('/index.html','POST')).status,405);
  report.controls.rejectedPathsAndMethod=true;
  // A missing/corrupt digest must fail without exposing bytes; then restore.
  // Mutate only a disposable copy of the input object and preserve its exact bytes.
  const key=join(store,'objects',first.sha256),saved=await readFile(key);
  const backup=key+'.control-backup';
  await rename(key,backup);
  try{
    let result=await rawRequest(encoded(first));assert.equal(result.status,502);assert.equal(result.bytes.length,0);
    const wrong=Buffer.from(saved);wrong[0]^=1;await writeFile(key,wrong,{flag:'wx'});
    result=await rawRequest(encoded(first));assert.equal(result.status,502);assert.equal(result.bytes.length,0);
    report.controls.missingAndCorruptRefused=true;
  }finally{await rm(key,{force:true});await rename(backup,key);}
  const recovered=await rawRequest(encoded(second));assert.equal(recovered.status,200);assert.equal(sha(recovered.bytes),first.sha256);
  report.controls.recovered=true;report.status='PASS';
} catch(e){report.firstFailure=String(e);throw e;}
finally{
  server.closeAllConnections();await new Promise(ok=>server.close(ok));
  await writeFile(join(out,'origin-controls.json'),JSON.stringify({...report,rows},null,2)+'\n');
}
console.log(JSON.stringify(report));
