import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {openDistribution} from './store.mjs';
import {selectStock} from './select-stock.mjs';
import {createCabinHandler} from './origin.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const [root,pin,evidence]=process.argv.slice(2);
await mkdir(resolve(evidence),{recursive:true});
const dist=await openDistribution(join(resolve(root),'blueprint.json'),pin,join(resolve(root),'store'));
const selected=await selectStock(dist);
const denied=dist.plan.artifacts.find(f=>f.url.startsWith('engines/modlab/')&&f.size>0);
const admitted=dist.plan.artifacts.find(f=>f.url.startsWith('engines/stock/')&&selected.allowed.has(f.url)&&f.size>0);
assert.ok(denied&&admitted,'Required positive and negative engine evidence');
const rows=[];
const server=createServer(createCabinHandler(dist,{allowed:selected.allowed,observe:r=>rows.push(r)}));
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const port=server.address().port;
function get(path){
 return new Promise((ok,no)=>{
  const req=request({hostname:'127.0.0.1',port,path},res=>{
   const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>ok({status:res.statusCode,bytes:Buffer.concat(chunks)}));
  });req.on('error',no);req.end();
 });
}
let report={...selected.report,positivePath:admitted.url,deniedPath:denied.url,result:'FAIL'};
try{
  const path=f=>'/'+f.url.split('/').map(encodeURIComponent).join('/');
  const ok=await get(path(admitted));assert.equal(ok.status,200);assert.equal(ok.bytes.length,admitted.size);
  assert.equal(sha(ok.bytes),admitted.sha256);
  const refused=await get(path(denied));assert.equal(refused.status,404);assert.equal(refused.bytes.length,0);
  const control=await get('/cedar-modlab.json');assert.equal(control.status,404);
  const shell=await get('/');assert.equal(shell.status,200);
  report.result='PASS';report.responses=rows;report.disallowedRefused=true;
}finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));
 await writeFile(join(resolve(evidence),'selected-origin.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({...report,responses:undefined}));
