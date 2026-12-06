// Cedar S1 experimental detached Ed25519 channel authority.
// IMPORTANT: this is not TUF, secure clock provenance, or multiwriter production storage.
import assert from 'node:assert/strict';
import {createHash,createPublicKey,verify as verifySignature} from 'node:crypto';
import {readFile,writeFile,rename,rm,mkdir,lstat,realpath} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const CHANNEL='stable';
export const ERROR={
 badRoot:'BAD_TRUST_ROOT',badSignature:'BAD_CHANNEL_SIGNATURE',
 stale:'NON_MONOTONIC_CHANNEL_GENERATION',expired:'EXPIRED_CHANNEL_METADATA',
 future:'FUTURE_CHANNEL_METADATA',identity:'RELEASE_IDENTITY_MISMATCH',
 missing:'UNVERIFIED_CABIN_ARTIFACT',malformed:'BAD_CHANNEL_SCHEMA',
 busy:'INCOMPLETE_PRIOR_TRANSACTION'};
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
const keys=(value,names)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).sort().join(',')===names.slice().sort().join(',');
const metaKeys=['schema','channel','generation','target','release','blueprintPin','issuedAt','expiresAt'];
export function canonical(metadata){
 if(!keys(metadata,metaKeys))fail(ERROR.malformed,'Signed channel fields differ');
 const m={schema:metadata.schema,channel:metadata.channel,
  generation:metadata.generation,target:metadata.target,
  release:metadata.release,blueprintPin:metadata.blueprintPin,
  issuedAt:metadata.issuedAt,expiresAt:metadata.expiresAt};
 if(m.schema!=='cedar.channel-s1/v1'||m.channel!==CHANNEL||
  !Number.isSafeInteger(m.generation)||m.generation<1||
  !['v1','v2'].includes(m.target)||
  !/^cedar:sha256:[a-f0-9]{64}$/.test(m.release)||
  !/^[a-f0-9]{64}$/.test(m.blueprintPin)||
  !Number.isSafeInteger(m.issuedAt)||!Number.isSafeInteger(m.expiresAt)||
  m.expiresAt<=m.issuedAt||m.expiresAt-m.issuedAt>604800)
  fail(ERROR.malformed,'Invalid bounded signed channel representation');
 return Buffer.from(JSON.stringify(m));
}
export function trustDigest(publicKey){
 const key=createPublicKey(publicKey);
 return sha(key.export({format:'der',type:'spki'}));
}
export function verifyEnvelope(envelope,{publicKey,trustedRootDigest,now,previous}){
 if(trustDigest(publicKey)!==trustedRootDigest)
  fail(ERROR.badRoot,'Trusted publisher root changed');
 if(!keys(envelope,['signed','signature'])||typeof envelope.signature!=='string'||
  !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.signature))
  fail(ERROR.malformed,'Unrecognized signed channel envelope');
 const bytes=canonical(envelope.signed),signature=Buffer.from(envelope.signature,'base64');
 if(signature.length!==64||signature.toString('base64')!==envelope.signature||
  !verifySignature(null,bytes,createPublicKey(publicKey),signature))
  fail(ERROR.badSignature,'Publisher Ed25519 signature not authenticated');
 if(!Number.isSafeInteger(now))fail(ERROR.malformed,'Fixture clock is invalid');
 if(envelope.signed.issuedAt>now+120)
  fail(ERROR.future,'Issuer time is beyond admitted clock window');
 if(envelope.signed.expiresAt<=now)
  fail(ERROR.expired,'Signed metadata is expired or frozen');
 if(previous&&envelope.signed.generation<=previous.generation)
  fail(ERROR.stale,'New channel sequence not strictly greater than retained state');
 return envelope.signed;
}
export async function verifyCabin(siteRoot,meta){
 const root=await realpath(resolve(siteRoot)),candidate=join(root,meta.target);
 const dir=await realpath(candidate),rel=relative(root,dir);
 if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))
  fail(ERROR.missing,'Cabin target escaped immutable store');
 const bpFile=join(dir,'blueprint.json');
 const bytes=await readFile(bpFile);
 if(sha(bytes)!==meta.blueprintPin)fail(ERROR.identity,'Release Blueprint digest does not match signed metadata');
 const blueprint=JSON.parse(bytes.toString('utf8'));
 if(blueprint.release!==meta.release||blueprint.schema!==1)
  fail(ERROR.identity,'Release manifest does not match authorized metadata');
 const producer=JSON.parse(await readFile(join(dir,'producer.json'),'utf8'));
 if(producer.pin!==meta.blueprintPin||producer.release!==meta.release)
  fail(ERROR.identity,'Original producer identity differs');
 const entry=await readFile(join(dir,'entry.mjs'),'utf8');
 if(!entry.includes("const pin='"+meta.blueprintPin+"';"))
  fail(ERROR.identity,'Browser entrypoint does not bind authorized Blueprint');
 const seen=new Set();
 for(const art of blueprint.artifacts){
  if(seen.has(art.url)||!art.url||art.url.includes('\\')||
    art.url.split('/').some(s=>!s||s==='.'||s==='..'))
    fail(ERROR.malformed,'Invalid or repeated artifact path');
  seen.add(art.url);
  const file=resolve(dir,art.url),relativePath=relative(dir,file);
  if(!relativePath||relativePath==='..'||relativePath.startsWith('..'+sep)||
    isAbsolute(relativePath))fail(ERROR.missing,'Artifact escaped Cabin root');
  const st=await lstat(file);
  if(!st.isFile()||st.isSymbolicLink()||await realpath(file)!==file)
    fail(ERROR.missing,'Unadmitted symlink or non-file artifact');
  const body=await readFile(file);
  if(body.length!==art.size||sha(body)!==art.sha256)
    fail(ERROR.missing,'Artifact digest/size differs: '+art.url);
 }
 return {target:meta.target,release:meta.release,pin:meta.blueprintPin,
  verifiedArtifacts:seen.size};
}
async function exists(path){try{await lstat(path);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
async function atomicJson(filename,value){
 const suffix='.'+process.pid+'.staged';
 const temp=filename+suffix;
 await writeFile(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
 try{await rename(temp,filename);}finally{await rm(temp,{force:true});}
}
export async function getActive(dir,options){
 const path=join(resolve(dir),'active.json');
 if(!await exists(path))return null;
 const state=JSON.parse(await readFile(path,'utf8'));
 if(!keys(state,['envelope'])||!keys(state.envelope,['signed','signature']))
  fail(ERROR.malformed,'Stored active reference malformed');
 const signed=verifyEnvelope(state.envelope,options);
 return {...signed,envelope:state.envelope};
}
export async function prepare(dir,siteRoot,envelope,options){
 dir=resolve(dir);
 await mkdir(dir,{recursive:true});
 if(await exists(join(dir,'journal.json')))fail(ERROR.busy,'Unreconciled pending channel');
 const active=await getActive(dir,options);
 const signed=verifyEnvelope(envelope,{...options,previous:active});
 const candidate=await verifyCabin(siteRoot,signed);
 const journal={schema:'cedar.channel-s1-journal/v1',
  previous:active?{generation:active.generation,target:active.target,pin:active.blueprintPin}:null,
  envelope,candidate};
 await writeFile(join(dir,'journal.json'),JSON.stringify(journal,null,2)+'\n',{flag:'wx',mode:0o600});
 return {prepared:true,from:active?.generation??0,to:signed.generation,candidate};
}
function activeMatches(signed,pin){
 return signed&&signed.generation===pin.generation&&signed.target===pin.target&&
  signed.blueprintPin===pin.pin;
}
export async function commit(dir,siteRoot,options,{fault=null}={}){
 dir=resolve(dir);
 const journal=JSON.parse(await readFile(join(dir,'journal.json'),'utf8'));
 if(journal.schema!=='cedar.channel-s1-journal/v1')
  fail(ERROR.malformed,'Unknown transaction journal');
 const active=await getActive(dir,options);
 if(journal.previous&&!activeMatches(active,journal.previous))
  fail(ERROR.busy,'Active pointer changed during staged transaction');
 if(!journal.previous&&active)fail(ERROR.busy,'Unexpected active channel');
 const signed=verifyEnvelope(journal.envelope,{...options,previous:active});
 const candidate=await verifyCabin(siteRoot,signed);
 assert.deepEqual(candidate,journal.candidate);
 if(fault==='before-pointer')throw Error('INJECTED_INTERRUPTION_BEFORE_POINTER_COMMIT');
 await atomicJson(join(dir,'active.json'),{envelope:journal.envelope});
 if(fault==='after-pointer')throw Error('INJECTED_INTERRUPTION_AFTER_POINTER_COMMIT');
 await rm(join(dir,'journal.json'));
 return {committed:true,generation:signed.generation,candidate};
}
export async function recover(dir,siteRoot,options){
 dir=resolve(dir);
 if(!await exists(join(dir,'journal.json')))
  return {recovered:false,reason:'NO_PENDING_TRANSACTION'};
 const journal=JSON.parse(await readFile(join(dir,'journal.json'),'utf8'));
 if(journal.schema!=='cedar.channel-s1-journal/v1')
  fail(ERROR.malformed,'Bad recovery journal');
 const active=await getActive(dir,options);
 const old=journal.previous;
 if((!old&&!active)||(old&&activeMatches(active,old))){
  await rm(join(dir,'journal.json'));
  return {recovered:true,disposition:'DISCARDED_PRE_ACTIVATION_STAGE',
   retainedGeneration:active?.generation??0};
 }
 if(active?.generation===journal.envelope.signed.generation){
  const signed=verifyEnvelope(journal.envelope,{...options,previous:old});
  if(active.release!==signed.release||active.blueprintPin!==signed.blueprintPin||
    active.target!==signed.target)
   fail(ERROR.busy,'Committed pointer and signed transaction disagree');
  await verifyCabin(siteRoot,signed);
  await rm(join(dir,'journal.json'));
  return {recovered:true,disposition:'CONFIRMED_COMMITTED_POINTER',
   retainedGeneration:active.generation};
 }
 fail(ERROR.busy,'Cannot reconcile divergent active pointer and pending journal');
}
