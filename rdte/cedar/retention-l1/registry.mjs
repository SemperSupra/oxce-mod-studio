// Cedar L1: conservative, host-owned retention roots and reversible quarantine.
// Build/distribution RDT&E only. Single-writer host. No permanent deletion,
// production release authority, client lease expiry or power-cut durability.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rename,rm,readdir,lstat,realpath,open} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {sha,openDistribution} from '../../cabin-distribution/store.mjs';
const schema='cedar.retention-l1/v1';
const digest=/^[a-f0-9]{64}$/;
export class Refusal extends Error {
 constructor(code,message){super(message);this.name='CedarRetentionRefusal';this.code=code;}
}
const deny=(code,message)=>{throw new Refusal(code,message);};
const exists=async path=>{
 try{await lstat(path);return true;}
 catch(e){if(e.code==='ENOENT')return false;throw e;}
};
const readJSON=async path=>JSON.parse(await readFile(path,'utf8'));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function atomicJson(path,obj){
 const temp=path+'.'+process.pid+'.staged';
 await writeFile(temp,JSON.stringify(obj,null,2)+'\n',{flag:'wx',mode:0o600});
 try{await rename(temp,path);}finally{await rm(temp,{force:true});}
}
async function trustedFile(root,path){
 const normalized=resolve(root,path),rel=relative(root,normalized);
 if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))
  deny('ESCAPE','Path outside approved store');
 if(await realpath(normalized)!==normalized)
  deny('LINK','Untrusted symlink');
 const st=await lstat(normalized);
 if(!st.isFile()||st.isSymbolicLink())deny('OBJECT','Not a regular immutable object');
 return readFile(normalized);
}
async function pinnedSourceFile(filename){
 const path=resolve(filename),actual=await realpath(path);
 if(actual!==path)deny('LINK','Blueprint source follows symlink');
 const st=await lstat(path);
 if(!st.isFile()||st.isSymbolicLink()||st.size>16*1024*1024)
  deny('SOURCE','Unexpected Blueprint source');
 return readFile(path);
}
const statePath=dir=>join(resolve(dir),'registry.json');
const journalPath=dir=>join(resolve(dir),'journal.json');
function checkState(s){
 if(s?.schema!==schema||!Number.isSafeInteger(s.generation)||s.generation<1||
  s.channels?.stable!=='v2'||!Array.isArray(s.rollback)||!Array.isArray(s.legalHolds)||
  typeof s.installations!=='object'||Array.isArray(s.installations)||
  typeof s.unknownOffline!=='boolean'||typeof s.quarantine!=='object'||
  !s.sources?.v1||!s.sources?.v2)deny('SCHEMA','Invalid durable roots state');
 for(const name of ['v1','v2']){
  const x=s.sources[name];
  if(typeof x.file!=='string'||!digest.test(x.pin)||!digest.test(x.cabinPin)||
   !/^cedar:sha256:[a-f0-9]{64}$/.test(x.release))
   deny('SCHEMA','Invalid stored exact source pin');
 }
 for(const x of [...s.rollback,...s.legalHolds,...Object.values(s.installations)])
  if(!['v1','v2'].includes(x))deny('SCHEMA','Unknown pinned release');
 for(const [id,pin] of Object.entries(s.quarantine))
  if(!digest.test(id)||pin!=='v1')deny('SCHEMA','Invalid reversible quarantine receipt');
 return s;
}
async function descriptor(s,release){
 const entry=s.sources[release],dir=resolve(s.storeDir),file=resolve(entry.file);
 const raw=await pinnedSourceFile(file);
 if(sha(raw)!==entry.pin)deny('SOURCE_PIN','Full release Blueprint changed');
 const blueprint=JSON.parse(raw.toString('utf8'));
 if(blueprint.schema!==1||!blueprint.profiles.some(x=>x.id==='cedar.full-distribution'))
  deny('SCHEMA','Unknown full distribution profile');
 return {entry,blueprint,file,refs:new Map(blueprint.artifacts.map(x=>[x.sha256,x]))};
}
async function enumerate(s){
 const dir=resolve(s.storeDir),objects=join(dir,'objects');
 if(await realpath(objects)!==objects)deny('LINK','Object store traverses symlink');
 const names=(await readdir(objects)).sort(),rows=[];
 for(const name of names){
  if(!digest.test(name))deny('OBJECT','Unexpected object store member');
  const bytes=await trustedFile(objects,name);
  if(sha(bytes)!==name)deny('TAMPER','Object digest differs from its address');
  rows.push({sha256:name,bytes:bytes.length});
 }
 return rows;
}
async function verifyLive(s,{expectComplete=true}={}){
 const rooted=new Set([s.channels.stable,...s.rollback,...s.legalHolds,
  ...Object.values(s.installations)]);
 const pinned=new Map();
 for(const name of rooted){
  const desc=await descriptor(s,name);
  for(const [digest,art] of desc.refs){
   const prior=pinned.get(digest);
   if(prior&&prior.size!==art.size)deny('IDENTITY','Conflicting identical digest sizes');
   pinned.set(digest,{size:art.size,by:[...(prior?.by??[]),name]});
  }
 }
 if(expectComplete){
  const all=await enumerate(s),available=new Map(all.map(x=>[x.sha256,x.bytes]));
  for(const [id,p] of pinned){
   if(available.get(id)!==p.size)deny('MISSING_LIVE','Live release has missing immutable object');
  }
 }
 return pinned;
}
export async function initialize({dir,store,sourceV1,sourceV2,cabinV1,cabinV2}){
 dir=resolve(dir);store=await realpath(resolve(store));
 await mkdir(dir,{recursive:true});
 if(await exists(statePath(dir)))deny('ALREADY_INITIALIZED','Retention state is not replaceable');
 const p1=await pinnedSourceFile(sourceV1),p2=await pinnedSourceFile(sourceV2);
 const s={schema,generation:1,storeDir:store,
  sources:{v1:{file:resolve(sourceV1),pin:sha(p1),release:cabinV1.release,cabinPin:cabinV1.pin},
   v2:{file:resolve(sourceV2),pin:sha(p2),release:cabinV2.release,cabinPin:cabinV2.pin}},
  channels:{stable:'v2'},rollback:['v1'],legalHolds:['v1'],
  installations:{'offline-device-v1':'v1'},unknownOffline:true,quarantine:{}};
 checkState(s);await verifyLive(s);
 await writeFile(statePath(dir),JSON.stringify(s,null,2)+'\n',{flag:'wx',mode:0o600});
 return {status:'INITIALIZED',generation:1,v1:s.sources.v1.pin,v2:s.sources.v2.pin};
}
export async function load(dir){
 const s=checkState(await readJSON(statePath(dir)));
 if(await exists(journalPath(dir)))deny('PENDING_JOURNAL','Recover transaction before use');
 return s;
}
export async function transition(dir,expectedGeneration,action,{ownerGrant=false}={}){
 if(!ownerGrant)deny('OWNER_GRANT_REQUIRED','No explicit owner retention decision');
 const s=await load(dir);
 if(s.generation!==expectedGeneration)deny('STALE_STATE','Retention generation changed');
 await verifyLive(s);
 const n=structuredClone(s);
 switch(action){
  case 'resolve-offline':n.unknownOffline=false;break;
  case 'release-rollback':n.rollback=n.rollback.filter(x=>x!=='v1');break;
  case 'uninstall-v1':delete n.installations['offline-device-v1'];break;
  case 'release-legal-hold':n.legalHolds=n.legalHolds.filter(x=>x!=='v1');break;
  default:deny('ACTION','Unsupported root mutation');
 }
 if(same({...s,generation:0},{...n,generation:0}))
  deny('NO_OP','This root is already absent');
 n.generation++;
 checkState(n);
 await verifyLive(n);
 await atomicJson(statePath(dir),n);
 return {action,generation:n.generation};
}
export async function plan(dir){
 const s=await load(dir);
 const all=await enumerate(s);
 const live=await verifyLive(s);
 const rawRoots=['stable-v2',...s.rollback.map(x=>'rollback-'+x),
  ...s.legalHolds.map(x=>'legal-'+x),
  ...Object.entries(s.installations).map(([id,p])=>'install-'+id+'-'+p)];
 const eligible=all.filter(x=>!live.has(x.sha256));
 const blocked=s.unknownOffline;
 const victims=blocked?[]:eligible;
 const result={scope:'CEDAR_L1_CONSERVATIVE_RETENTION_PLAN',generation:s.generation,
  storeDir:s.storeDir,blocked,reason:blocked?'UNKNOWN_OFFLINE_CLIENTS':null,
  roots:rawRoots,objects:all.length,liveObjects:live.size,
  candidates:eligible.length,victims:victims.map(x=>x.sha256),
  eligibleBytes:victims.reduce((n,x)=>n+x.bytes,0),
  mode:'REVERSIBLE_QUARANTINE_ONLY_NO_DELETE'};
 return {...result,planDigest:sha(Buffer.from(JSON.stringify(result)))};
}
async function exclusive(dir,callback){
 const lock=join(resolve(dir),'exclusive-writer.lock');
 let fh;
 try{fh=await open(lock,'wx',0o600);}
 catch(e){if(e.code==='EEXIST')deny('BUSY','Single writer still active');throw e;}
 try{return await callback();}
 finally{await fh.close();await rm(lock,{force:true});}
}
export async function quarantine(dir,request,{ownerGrant=false,fault=null}={}){
 if(!ownerGrant)deny('OWNER_GRANT_REQUIRED','No explicit owner quarantine approval');
 dir=resolve(dir);
 return exclusive(dir,async()=>{
  const desired=await plan(dir);
  if(desired.blocked)deny('OFFLINE_FENCE','Unknown offline clients prevent quarantine');
  if(desired.generation!==request.generation||desired.planDigest!==request.planDigest)
   deny('STALE_PLAN','Exact candidate plan differs from approved plan');
  if(desired.victims.length===0)deny('NO_VICTIMS','No unreferenced artifacts');
  const s=await load(dir),quarantineDir=join(s.storeDir,'quarantine');
  await mkdir(quarantineDir,{recursive:true});
  if(await exists(journalPath(dir)))deny('PENDING_JOURNAL','Previous quarantine must be recovered');
  const after=structuredClone(s);
  for(const id of desired.victims)after.quarantine[id]='v1';
  after.generation++;
  const journal={schema:'cedar.retention-l1-journal/v1',
   previousGeneration:s.generation,nextGeneration:after.generation,
   approvedDigest:desired.planDigest,victims:desired.victims,
   nextState:after};
  await writeFile(journalPath(dir),JSON.stringify(journal,null,2)+'\n',{flag:'wx',mode:0o600});
  for(let i=0;i<desired.victims.length;i++){
   const id=desired.victims[i];
   await rename(join(s.storeDir,'objects',id),join(quarantineDir,id));
   if(fault==='during-moves'&&i===0)throw Error('INJECTED_INTERRUPTION_DURING_QUARANTINE');
  }
  await verifyLive(after);
  await atomicJson(statePath(dir),after);
  if(fault==='after-pointer')throw Error('INJECTED_INTERRUPTION_AFTER_COMMITTED_STATE');
  await rm(journalPath(dir));
  return {status:'QUARANTINED',generation:after.generation,
   quarantined:desired.victims.length,objectIds:desired.victims};
 });
}
export async function recover(dir,{ownerGrant=false}={}){
 if(!ownerGrant)deny('OWNER_GRANT_REQUIRED','Recovery requires same owner scope');
 dir=resolve(dir);
 return exclusive(dir,async()=>{
  const jp=journalPath(dir);
  if(!await exists(jp))return {status:'NO_JOURNAL'};
  const j=await readJSON(jp);
  if(j.schema!=='cedar.retention-l1-journal/v1'||!Array.isArray(j.victims)||
   !j.victims.every(x=>digest.test(x))||j.nextGeneration!==j.previousGeneration+1)
   deny('JOURNAL','Unknown durable journal format');
  const s=checkState(await readJSON(statePath(dir)));
  const pool=join(s.storeDir,'objects'),q=join(s.storeDir,'quarantine');
  if(s.generation===j.previousGeneration){
   let restored=0;
   for(const id of j.victims){
    const from=join(q,id),dest=join(pool,id);
    if(await exists(from)){
     if(await exists(dest))deny('CONFLICT','Quarantine and live digest both exist');
     const data=await readFile(from);
     if(sha(data)!==id)deny('TAMPER','Quarantine payload altered');
     await rename(from,dest);restored++;
    }else if(!await exists(dest))deny('MISSING','Journaled digest lost');
   }
   await verifyLive(s);await rm(jp);
   return {status:'RESTORED_BEFORE_COMMIT',restored,generation:s.generation};
  }
  if(s.generation===j.nextGeneration){
   if(!same(s,j.nextState))deny('CONFLICT','Committed pointer differs from staged journal');
   for(const id of j.victims){
    if(await exists(join(pool,id))||!await exists(join(q,id)))
     deny('CONFLICT','Committed quarantine object position differs');
    const data=await readFile(join(q,id));
    if(sha(data)!==id)deny('TAMPER','Committed quarantine object altered');
   }
   await verifyLive(s);await rm(jp);
   return {status:'CONFIRMED_COMMITTED',generation:s.generation};
  }
  deny('CONFLICT','Unexpected state generation at restart');
 });
}
