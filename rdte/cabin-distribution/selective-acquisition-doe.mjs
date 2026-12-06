// RDT&E only: compare cold full vs selected object acquisition over the same
// disposable loopback mirror. Keep the original trusted Blueprint unchanged.
// No production publication, new manifest format, or CDRE resident module.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,writeFile,readdir,stat,rename,rm,lstat} from 'node:fs/promises';
import {join,resolve,dirname,sep} from 'node:path';
import {openDistribution,sha} from './store.mjs';
import {selectStock} from './select-stock.mjs';

const [rootArg,pin,destArg,evidenceArg]=process.argv.slice(2);
assert.ok(rootArg&&pin&&destArg&&evidenceArg,'Usage: selective-acquisition-doe.mjs FULL_FIXTURE PIN FRESH_DEST EVIDENCE');
const root=resolve(rootArg),dest=resolve(destArg),evidence=resolve(evidenceArg);
assert.ok(dest!==root&&!dest.startsWith(root+sep)&&!root.startsWith(dest+sep));
await mkdir(evidence,{recursive:true});
await assert.rejects(lstat(dest),{code:'ENOENT'});
const blueprint=join(root,'blueprint.json');
const full=await openDistribution(blueprint,pin,join(root,'store'));
const unique=new Map();
for(const f of full.plan.artifacts){
  if(unique.has(f.sha256))assert.equal(unique.get(f.sha256).size,f.size);
  else unique.set(f.sha256,f);
}
const rows=[];let phase='full',fault=null;
const server=createServer(async(req,res)=>{
  const match=/^\/objects\/([a-f0-9]{64})$/.exec(req.url);
  const digest=match?.[1]??null;
  const row={phase,digest,status:0,bodyBytes:0};rows.push(row);
  const send=(status,bytes=Buffer.alloc(0))=>{
    row.status=status;row.bodyBytes=bytes.length;
    res.writeHead(status,{'Content-Length':String(bytes.length),'Cache-Control':'no-store'});
    res.end(bytes);
  };
  if(req.method!=='GET'||!unique.has(digest)){send(404);return;}
  try{
    const b=await full.read(unique.get(digest).url);
    if(fault===digest){assert.ok(b.length);b[0]^=1;}
    send(200,b);
  }catch{send(500);}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const mirror='http://127.0.0.1:'+server.address().port+'/';
const remote=await openDistribution(blueprint,pin,mirror);
const report={scope:'ACTUAL_STOCK_SELECTIVE_OBJECT_ACQUISITION_DOE',status:'FAIL',
  mirror:'disposable loopback; publisher full store already recovered',
  distributionRelease:full.plan.release,blueprintSha256:pin};
function ledger(name,expected){
  const rs=rows.filter(r=>r.phase===name);
  assert.equal(rs.length,expected.size);
  assert.ok(rs.every(r=>r.status===200));
  const actual=new Map(rs.map(r=>[r.digest,r.bodyBytes]));
  assert.equal(actual.size,rs.length,'Duplicate digest download');
  assert.deepEqual(actual,expected);
  return {requests:rs.length,bodyBytes:rs.reduce((n,r)=>n+r.bodyBytes,0)};
}
async function acquireSelected(target){
  await assert.rejects(lstat(target),{code:'ENOENT'});
  const scratch=await mkdtemp(join(dirname(target),'.cedar-selected-'));
  const pool=join(scratch,'store','objects');
  await mkdir(pool,{recursive:true});
  const seen=new Map(),byPath=new Map(remote.plan.artifacts.map(f=>[f.url,f]));
  const read=async name=>{
    const f=byPath.get(name);assert.ok(f,'Unlisted path: '+name);
    const key=join(pool,f.sha256);
    if(!seen.has(f.sha256)){
      const bytes=await remote.read(name);
      await writeFile(key,bytes,{flag:'wx'});
      seen.set(f.sha256,f.size);
      return bytes;
    }
    const bytes=await readFile(key);
    assert.equal(bytes.length,f.size);assert.equal(sha(bytes),f.sha256);
    return bytes;
  };
  try{
    const selection=await selectStock({...remote,read});
    const selected=remote.plan.artifacts.filter(f=>selection.allowed.has(f.url));
    const expected=new Map(selected.map(f=>[f.sha256,f.size]));
    for(const f of selected)if(!seen.has(f.sha256))await read(f.url);
    assert.deepEqual(seen,expected,'Acquired a digest outside the selected closure');
    const names=await readdir(pool);
    assert.equal(names.length,expected.size);
    for(const name of names){
      assert.ok(expected.has(name));
      const b=await readFile(join(pool,name));
      assert.equal(b.length,expected.get(name));assert.equal(sha(b),name);
    }
    const raw=await readFile(blueprint);assert.equal(sha(raw),pin);
    await writeFile(join(scratch,'blueprint.json'),raw,{flag:'wx'});
    await assert.rejects(lstat(target),{code:'ENOENT'});
    await rename(scratch,target);
    return {selection:selection.report,expected};
  }finally{await rm(scratch,{recursive:true,force:true});}
}
try{
  const baselineExpected=new Map([...unique].map(([d,f])=>[d,f.size]));
  for(const f of unique.values())await remote.read(f.url);
  report.full=ledger('full',baselineExpected);
  phase='selected';
  const selected=await acquireSelected(dest);
  report.selected=ledger('selected',selected.expected);
  report.closure=selected.selection;
  assert.equal(report.selected.bodyBytes,selected.selection.selectedUniqueBytes);
  assert.equal(report.selected.requests,selected.selection.selectedDigestObjects);
  assert.ok(report.selected.bodyBytes<report.full.bodyBytes);
  report.savedBytes=report.full.bodyBytes-report.selected.bodyBytes;
  report.savedRequests=report.full.requests-report.selected.requests;
  report.unselectedDigests=unique.size-selected.expected.size;
  assert.ok(report.unselectedDigests>0);
  // A denied profile must not be reconstructed from this partial local store.
  const excluded=full.plan.artifacts.find(f=>f.url.startsWith('engines/modlab/')&&!selected.expected.has(f.sha256)&&f.size>0);
  assert.ok(excluded);
  const partial=await openDistribution(join(dest,'blueprint.json'),pin,join(dest,'store'));
  await assert.rejects(partial.read(excluded.url),{code:'ENOENT'});
  report.missingExcludedObject=true;
  // Negative: same-length corrupt control object must prevent publication.
  phase='corrupt';
  fault=full.plan.artifacts.find(f=>f.url==='cedar-policy.json').sha256;
  const failed=dest+'-corrupt';
  await assert.rejects(acquireSelected(failed),/Object digest mismatch/);
  await assert.rejects(lstat(failed),{code:'ENOENT'});
  assert.ok(!(await readdir(dirname(dest))).some(n=>n.startsWith('.cedar-selected-')));
  report.corruptRejectedWithoutPublication=true;
  report.status='PASS';
} catch(error){report.firstFailure=String(error);throw error;}
finally{
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await writeFile(join(evidence,'selective-acquisition.json'),JSON.stringify({...report,rows},null,2)+'\n');
}
console.log(JSON.stringify(report));
