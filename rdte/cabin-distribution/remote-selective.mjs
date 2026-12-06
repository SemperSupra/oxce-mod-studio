// R6: real retained full OXCE/ModLab digest store, ephemeral local HTTP mirror.
// The receiver has only the independently pinned full Blueprint, no original object bytes.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,lstat,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {acquireStock} from './acquire-stock.mjs';
import {openDistribution} from './store.mjs';
import {selectStock} from './select-stock.mjs';
const [root,work,pin]=process.argv.slice(2);
assert.match(pin,/^[a-f0-9]{64}$/);
const source=resolve(root),output=resolve(work);
await mkdir(output);
const results={scope:'ACTUAL_REMOTE_SELECTIVE_STOCK_CABIN',status:'FAIL',http:[],controls:{}};
let mode='normal',faultHash=null;
const server=createServer(async(req,res)=>{
  const m=/^\/objects\/([a-f0-9]{64})$/.exec(req.url??'');
  if(req.method!=='GET'||!m){res.writeHead(404);res.end();return;}
  const digest=m[1],row={digest,mode,status:200,bodyBytes:0};results.http.push(row);
  try{
    let bytes=await readFile(join(source,'store','objects',digest));
    if(mode!=='normal'&&digest===faultHash){
      if(mode==='missing'){row.status=404;res.writeHead(404);res.end();return;}
      if(mode==='redirect'){row.status=302;res.writeHead(302,{Location:'/objects/'+digest});res.end();return;}
      if(mode==='corrupt'){bytes=Buffer.from(bytes);bytes[0]^=1;}
      if(mode==='oversize')bytes=Buffer.concat([bytes,Buffer.from([0])]);
    }
    row.bodyBytes=bytes.length;
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':String(bytes.length),'Cache-Control':'no-store'});
    res.end(bytes);
  }catch{row.status=500;res.writeHead(500);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/';
try{
  const verified=await openDistribution(join(source,'blueprint.json'),pin,join(source,'store'));
  const selection=await selectStock(verified);
  const target=verified.plan.artifacts.find(f=>selection.allowed.has(f.url)&&f.size>0);
  assert.ok(target);
  const count=results.http.length;
  await assert.rejects(acquireStock(join(source,'blueprint.json'),'0'.repeat(64),url,join(output,'bad-pin')),/Blueprint pin mismatch/);
  assert.equal(results.http.length,count);results.controls.badPin=true;
  const start=results.http.length;
  const report=await acquireStock(join(source,'blueprint.json'),pin,url,join(output,'selected'));
  const successes=results.http.slice(start).filter(x=>x.mode==='normal'&&x.status===200);
  const metadata=['cedar-policy.json','cedar-stock.json','sw.js'];
  const fByPath=new Map(verified.plan.artifacts.map(f=>[f.url,f]));
  const metadataBytes=metadata.reduce((n,name)=>n+fByPath.get(name).size,0);
  assert.equal(successes.length,report.selectedObjects+metadata.length);
  assert.equal(successes.reduce((n,x)=>n+x.bodyBytes,0),report.selectedUniqueBytes+metadataBytes);
  const selected=await openDistribution(join(output,'selected','blueprint.json'),report.selectedBlueprintSha256,
    join(output,'selected','store'));
  assert.equal(selected.plan.artifacts.length,report.selectedPaths);
  assert.equal(new Set(successes.slice(metadata.length).map(x=>x.digest)).size,report.selectedObjects);
  assert.deepEqual(successes.slice(metadata.length).map(x=>x.digest).sort(),
    [...new Set(selected.plan.artifacts.map(f=>f.sha256))].sort());
  results.report=report;
  results.measured={requests:successes.length,metadataRequests:metadata.length,materializationObjectRequests:report.selectedObjects,
    metadataBytes,remoteBodyBytes:successes.reduce((n,x)=>n+x.bodyBytes,0),
    selectedObjectBytes:report.selectedUniqueBytes,fullObjectBytes:180826385,
    netAvoidedObjectBytes:180826385-report.selectedUniqueBytes};
  for(const kind of ['missing','redirect','corrupt','oversize']){
    mode=kind;faultHash=target.sha256;
    const dest=join(output,'failed-'+kind);
    await assert.rejects(acquireStock(join(source,'blueprint.json'),pin,url,dest));
    await assert.rejects(lstat(dest),{code:'ENOENT'});
    assert.ok(!(await readdir(output)).some(x=>x.startsWith('.cedar-c6-')),'Incomplete staging survived');
    results.controls[kind]=true;
  }
  mode='normal';faultHash=null;
  await assert.rejects(selected.read('cedar-modlab.json'),{code:'UNKNOWN_CABIN_PATH'});
  results.controls.modlabAbsent=true;
  results.status='PASS';
}catch(e){results.firstFailure=String(e);throw e;}
finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));
  await writeFile(join(output,'remote-selection.json'),JSON.stringify(results,null,2)+'\n');}
console.log(JSON.stringify({scope:results.scope,status:results.status,report:results.report,measured:results.measured,controls:results.controls}));
