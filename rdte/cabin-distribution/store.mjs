#!/usr/bin/env node
// Cedar build/distribution tooling. Not part of the resident CDRE shim.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, mkdir, writeFile, mkdtemp, rm, rename, copyFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve as pathResolve, relative, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inventoryEvoForge as inventory } from '../cedar/inventory-evoforge.mjs';
import { resolve, LIMITS } from '../cedar/core.mjs';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashJSON = data => sha(JSON.stringify(data));
const profile = 'cedar.full-distribution';
const job = 'cedar.materialize';
const maxTotal = 1024 * 1024 * 1024;
const absent = async p => { try { await lstat(p); return false; } catch(e) { if(e.code==='ENOENT') return true; throw e; } };
const inside = (parent, child) => {
  const r=relative(parent,child);
  return !r || (!isAbsolute(r) && r!=='..' && !r.startsWith('..'+sep));
};
async function directory(p){
  const info=await lstat(p);
  assert.ok(info.isDirectory()&&!info.isSymbolicLink(),'Not a real directory: '+p);
  assert.equal(await realpath(p),p,'Directory traverses a symlink');
}
async function verifiedFile(p,f){
  const s=await lstat(p);
  assert.ok(s.isFile()&&!s.isSymbolicLink(),'Not a regular object: '+p);
  assert.equal(await realpath(p),p,'File traverses a symlink');
  assert.equal(s.size,f.size,'Unexpected object size: '+f.url);
  const bytes=await readFile(p);
  assert.equal(bytes.length,f.size);assert.equal(sha(bytes),f.sha256,'Object digest mismatch: '+f.url);
  return bytes;
}
export function toBlueprint(rows){
  const release='cedar:sha256:'+hashJSON(rows);
  const artifacts=rows.map((r,i)=>({id:'artifact:'+i,url:r.path,size:r.size,sha256:r.sha256}));
  return {schema:1,release,artifacts,
    components:[{id:'distribution',requires:[],artifacts:artifacts.map(a=>a.id)}],
    profiles:[{id:profile,job,requires:['filesystem'],roots:['distribution']}]};
}
function distributionPlan(blueprint){
  // This is a materialization profile, never application/engine admission.
  const plan=resolve(blueprint,{job,profile,host:['filesystem'],admittedRelease:blueprint.release,admittedProfiles:[profile]});
  const rows=plan.artifacts.map(a=>({path:a.url,sha256:a.sha256,size:a.size}));
  assert.deepEqual(blueprint,toBlueprint(rows),'Not the generated full-distribution Blueprint');
  assert.ok(rows.length&&plan.materializedBytes<=maxTotal,'Distribution exceeds bounded experiment');
  // Also reject paths that collide on case-insensitive hosts or as directories.
  const nodes=new Map();
  for(const f of plan.artifacts){
    const parts=f.url.split('/');
    for(let i=1;i<=parts.length;i++){
      const p=parts.slice(0,i).join('/'), k=p.normalize('NFC').toLowerCase(), type=i===parts.length?'file':'directory';
      const previous=nodes.get(k);
      assert.ok(!previous||(previous.p===p&&previous.type==='directory'&&type==='directory'),'Colliding distribution path: '+p);
      nodes.set(k,{p,type});
    }
  }
  return plan;
}
export async function pack(source,store,output){
  source=pathResolve(source);store=pathResolve(store);output=pathResolve(output);
  await directory(source);
  assert.ok(!inside(source,store)&&!inside(source,output)&&!inside(store,source)&&!inside(store,output),'Source, store and Blueprint must be separate');
  assert.ok(await absent(output),'Blueprint already exists');
  const rows=await inventory(source);
  const blueprint=toBlueprint(rows),plan=distributionPlan(blueprint);
  await mkdir(store,{recursive:true});await directory(store);
  const objects=join(store,'objects');await mkdir(objects,{recursive:true});await directory(objects);
  let newObjects=0,reusedObjects=0,newBytes=0;
  // Exclusive trusted store writer; no concurrent untrusted filesystem mutation.
  for(const f of plan.artifacts){
    const bytes=await verifiedFile(join(source,f.url),f),target=join(objects,f.sha256);
    if(await absent(target)){
      await writeFile(target,bytes,{flag:'wx'});newObjects++;newBytes+=bytes.length;
    }else{await verifiedFile(target,f);reusedObjects++;}
  }
  const raw=Buffer.from(JSON.stringify(blueprint,null,2)+'\n');
  await writeFile(output,raw,{flag:'wx'});
  return {release:plan.release,blueprintSha256:sha(raw),paths:plan.artifacts.length,
    logicalBytes:plan.materializedBytes,uniqueBytes:plan.uniqueBytes,newObjects,reusedObjects,newBytes};
}
function mirrorURL(value){
  if(!/^https?:\/\//i.test(value))return null;
  const u=new URL(value);
  assert.ok(!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.endsWith('/'),'Use a credential-free mirror base ending in /');
  assert.ok(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(u.hostname)),
    'Remote mirrors require HTTPS; HTTP only on loopback');
  return u;
}
async function remoteObject(base,f){
  const url=new URL('objects/'+f.sha256,base);
  const r=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(60000)});
  assert.ok(r.ok&&r.body,'Object request failed: '+r.status);
  const reader=r.body.getReader(), chunks=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      assert.ok(size+value.length<=f.size,'Object exceeds admitted size');
      chunks.push(Buffer.from(value));size+=value.length;
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=Buffer.concat(chunks,size);
  assert.equal(size,f.size,'Object length mismatch');assert.equal(sha(bytes),f.sha256,'Object digest mismatch');
  return bytes;
}
// Shared read-only acquisition boundary for the materializer and selective origin.
export async function openDistribution(blueprintFile,expectedPin,source){
  assert.match(expectedPin,/^[a-f0-9]{64}$/,'Separate exact Blueprint SHA-256 pin required');
  const metadata=await lstat(blueprintFile);
  assert.ok(metadata.isFile()&&!metadata.isSymbolicLink()&&metadata.size<=16*1024*1024,'Invalid or oversized Blueprint');
  const raw=await readFile(blueprintFile);
  assert.ok(raw.length<=16*1024*1024,'Blueprint too large');assert.equal(sha(raw),expectedPin,'Blueprint pin mismatch');
  const blueprint=JSON.parse(raw.toString('utf8')),plan=distributionPlan(blueprint);
  const mirror=mirrorURL(source),local=mirror?null:pathResolve(source);
  if(local){await directory(local);await directory(join(local,'objects'));}
  const paths=new Map(plan.artifacts.map(f=>[f.url,f]));
  const read=async name=>{
    const f=paths.get(name);
    if(!f)throw Object.assign(Error('Unknown Cabin path: '+name),{code:'UNKNOWN_CABIN_PATH'});
    return mirror?remoteObject(mirror,f):verifiedFile(join(local,'objects',f.sha256),f);
  };
  return Object.freeze({plan,blueprint,local,mode:mirror?'http':'local',blueprintSha256:expectedPin,read});
}
export async function materialize(blueprintFile,expectedPin,source,destination){
  const distribution=await openDistribution(blueprintFile,expectedPin,source);
  const {plan,blueprint,local,mode}=distribution;
  const dest=pathResolve(destination), parent=dirname(dest);
  await directory(parent);
  assert.ok(await absent(dest),'Destination already exists');
  assert.ok(!local||(!inside(local,dest)&&!inside(dest,local)),'Destination overlaps object store');
  const scratch=await mkdtemp(join(parent,'.cedar-stage-'));
  const pool=join(scratch,'objects'),stage=join(scratch,'cabin');
  await mkdir(pool);await mkdir(stage);
  const seen=new Set();let acquiredBytes=0,networkBytes=0,objectRequests=0;
  try{
    for(const f of plan.artifacts){
      const key=join(pool,f.sha256);
      if(!seen.has(f.sha256)){
        const bytes=await distribution.read(f.url);
        await writeFile(key,bytes,{flag:'wx'});seen.add(f.sha256);acquiredBytes+=bytes.length;
        if(mode==='http'){networkBytes+=bytes.length;objectRequests++;}
      }
      const target=join(stage,f.url);
      await mkdir(dirname(target),{recursive:true});await copyFile(key,target,1);
    }
    const actual=await inventory(stage);
    assert.deepEqual(toBlueprint(actual),blueprint,'Reconstituted Cabin inventory differs');
    assert.ok(await absent(dest),'Destination appeared during staging');
    // Exclusive trusted destination parent; no in-place update or multiwriter claim.
    await rename(stage,dest);
    return {release:plan.release,blueprintSha256:expectedPin,paths:plan.artifacts.length,
      verifiedObjects:seen.size,logicalBytes:plan.materializedBytes,acquiredBytes,networkBytes,objectRequests,
      mode,published:true};
  }finally{await rm(scratch,{recursive:true,force:true});}
}
async function main(args){
  if(args[0]==='pack'&&args.length===4)return pack(...args.slice(1));
  if(args[0]==='materialize'&&args.length===5)return materialize(...args.slice(1));
  throw Error('Usage: store.mjs pack SITE STORE BLUEPRINT | materialize BLUEPRINT TRUSTED_SHA256 STORE_OR_MIRROR DESTINATION');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(pathResolve(process.argv[1])).href){
  main(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});
}
