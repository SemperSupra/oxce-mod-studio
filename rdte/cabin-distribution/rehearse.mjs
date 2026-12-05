// Real workload repetition and negative controls. Local HTTP fixture is not a production server.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, readdir, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { pack, materialize, sha } from './store.mjs';
const [site,work]=process.argv.slice(2).map(p=>resolve(p));
await mkdir(work);
const store=join(work,'store'), blueprint=join(work,'blueprint.json'), repeated=join(work,'repeat-blueprint.json');
const report={scope:'ACTUAL_FULL_DISTRIBUTION_CABIN_REHEARSAL',status:'FAIL',controls:{}};
const requests=[];let fault=null,server;
const record=async()=>writeFile(join(work,'receipt.json'),JSON.stringify({...report,requests},null,2)+'\n');
try{
  report.pack=await pack(site,store,blueprint);
  report.repeat=await pack(site,store,repeated);
  assert.equal(report.repeat.newObjects,0);assert.equal(report.repeat.newBytes,0);
  assert.equal(report.repeat.blueprintSha256,report.pack.blueprintSha256);
  assert.deepEqual(await readFile(blueprint),await readFile(repeated));
  const pin=report.pack.blueprintSha256;
  report.local=await materialize(blueprint,pin,store,join(work,'local'));
  assert.equal(report.local.networkBytes,0);assert.equal(report.local.acquiredBytes,report.pack.uniqueBytes);
  const manifest=JSON.parse(await readFile(blueprint,'utf8')), first=manifest.artifacts.find(f=>f.size>0);
  assert.ok(first);
  server=createServer(async(req,res)=>{
    const m=/^\/objects\/([a-f0-9]{64})$/.exec(req.url);
    if(req.method!=='GET'||!m){res.writeHead(404);res.end();return;}
    const digest=m[1],row={digest,bytes:0,status:200,fault:fault?.mode??null};requests.push(row);
    try{
      let bytes=await readFile(join(store,'objects',digest));
      if(fault?.digest===digest){
        if(fault.mode==='missing'){row.status=404;res.writeHead(404);res.end();return;}
        if(fault.mode==='redirect'){row.status=302;res.writeHead(302,{Location:'/objects/'+digest});res.end();return;}
        if(fault.mode==='corrupt')bytes[0]^=1;
        if(fault.mode==='oversize')bytes=Buffer.concat([bytes,Buffer.from([0])]);
      }
      row.bytes=bytes.length;res.writeHead(200,{'Content-Length':String(bytes.length),'Cache-Control':'no-store'});res.end(bytes);
    }catch{row.status=500;res.writeHead(500);res.end();}
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const url='http://127.0.0.1:'+server.address().port+'/';
  report.http=await materialize(blueprint,pin,url,join(work,'http'));
  assert.equal(report.http.networkBytes,report.pack.uniqueBytes);
  assert.equal(report.http.objectRequests,report.pack.newObjects);
  assert.equal(new Set(requests.map(r=>r.digest)).size,requests.length);
  assert.equal(requests.reduce((sum,r)=>sum+r.bytes,0),report.http.networkBytes);
  const count=requests.length;
  await assert.rejects(materialize(blueprint,'0'.repeat(64),url,join(work,'bad-pin')),/Blueprint pin mismatch/);
  assert.equal(requests.length,count);report.controls.badPin=true;
  const existing=join(work,'existing');await mkdir(existing);await writeFile(join(existing,'sentinel'),'unchanged');
  await assert.rejects(materialize(blueprint,pin,url,existing),/already exists/);
  assert.equal(await readFile(join(existing,'sentinel'),'utf8'),'unchanged');report.controls.destinationPreserved=true;
  for(const mode of ['missing','redirect','corrupt','oversize']){
    fault={digest:first.sha256,mode};
    const target=join(work,'failed-'+mode);
    await assert.rejects(materialize(blueprint,pin,url,target));
    await assert.rejects(lstat(target),{code:'ENOENT'});
    assert.ok(!(await readdir(work)).some(p=>p.startsWith('.cedar-stage-')));
    report.controls[mode]=true;
  }
  fault=null;
  // A separately pinned but malformed Blueprint still cannot escape the root.
  manifest.artifacts[0].url='../escape';
  const tampered=Buffer.from(JSON.stringify(manifest)), invalid=join(work,'invalid-blueprint.json');
  await writeFile(invalid,tampered);
  await assert.rejects(materialize(invalid,sha(tampered),url,join(work,'invalid-path')),e=>e.code==='PATH');
  report.controls.pathTraversal=true;
  report.status='PASS';
} catch(e){report.firstFailure=String(e);throw e;}
finally{if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}await record();}
console.log(JSON.stringify({...report,requests:undefined},null,2));
