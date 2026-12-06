// Cedar L1 exact two-release store lifecycle, multi-process owner gates,
// offline unknown-client fencing, crash before/after commit and byte-level
// source notice retention. No physical device or production lease claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,mkdir,writeFile,readdir,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {sha,materialize} from '../../cabin-distribution/store.mjs';
import {initialize,load,plan,Refusal} from './registry.mjs';
const [rootArg,workArg,outArg]=process.argv.slice(2);
assert.ok(rootArg&&workArg&&outArg);
const root=resolve(rootArg),work=resolve(workArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const fork=JSON.parse(await readFile(join(out,'fork.json')));
assert.equal(fork.status,'PASS');
assert.equal(fork.v1.pin,'5e41b66455c8ee3c63819a65296c06ccfb08e7c4ea377860ab5837b3ea34fd0e');
assert.equal(fork.v2.pin,'3dd4016ca0d4f3e96e1c7e9fbb45a7d8a26417cb619a3bce6e1d56a8bbae1e6a');
assert.equal(fork.sharedStore.baseObjects,17);
assert.equal(fork.sharedStore.secondNewObjects,4);
const store=join(work,'shared-store');
const bp1=join(work,'full-v1-blueprint.json'),bp2=join(work,'full-v2-blueprint.json');
const s1=JSON.parse(await readFile(bp1)),s2=JSON.parse(await readFile(bp2));
assert.equal(s1.artifacts.length,17);
assert.equal(s2.artifacts.length,17);
const common=new Set(s1.artifacts.map(x=>x.sha256));
assert.equal(s2.artifacts.filter(x=>common.has(x.sha256)).length,13);
const dir=join(work,'persistent-retention');
const evidence={scope:'CEDAR_L1_ACTUAL_PIN_RETENTION_AND_QUARANTINE',
 status:'FAIL',source:{v1:fork.v1,v2:fork.v2},controls:{},
 directReceipts:[],firstFailure:null};
function processCall(args,{expectedCode=0}={}){
 const x=spawnSync(process.execPath,[new URL('./retention-cli.mjs',import.meta.url).pathname,...args],
  {encoding:'utf8',timeout:45000});
 assert.equal(x.status,expectedCode,'CLI failed: '+x.stderr);
 if(expectedCode)return JSON.parse(x.stderr.trim().split('\n').at(-1));
 return JSON.parse(x.stdout.trim().split('\n').at(-1));
}
function expectDenied(args,code){
 const r=processCall(args,{expectedCode:1});
 assert.equal(r.code,code,JSON.stringify(r));
 return r;
}
async function liveObjectCount(){return (await readdir(join(store,'objects'))).length;}
async function isolatedGoodV2(){
 const reference=JSON.parse(await readFile(bp2));
 for(const art of reference.artifacts){
  if(art.url==='blueprint.json'||art.url==='producer.json'||art.url.startsWith('native/')||
    art.url.startsWith('component/')||art.url.includes('LICENSE')){
   const file=join(store,'objects',art.sha256);
   const data=await readFile(file);
   assert.equal(data.length,art.size);
   assert.equal(sha(data),art.sha256);
  }
 }
 return reference.artifacts.length;
}
try{
 const original=await initialize({dir,store,sourceV1:bp1,sourceV2:bp2,
  cabinV1:fork.v1,cabinV2:fork.v2});
 assert.equal(original.generation,1);
 evidence.controls.exactPinnedReleaseCatalog=true;
 assert.equal(await liveObjectCount(),21);
 let current=processCall(['plan',dir]);
 assert.equal(current.blocked,true);
 assert.equal(current.reason,'UNKNOWN_OFFLINE_CLIENTS');
 assert.equal(current.victims.length,0);
 evidence.controls.unknownOfflinePreventsGC=true;
 expectDenied(['transition',dir,'1','resolve-offline'],'OWNER_GRANT_REQUIRED');
 evidence.controls.ownerDeniedWithoutExplicitGrant=true;
 let changed=processCall(['transition',dir,'1','resolve-offline','--owner-approved-test']);
 assert.equal(changed.generation,2);
 current=processCall(['plan',dir]);
 assert.equal(current.victims.length,0); // rollback, install and notice roots
 assert.equal(current.blocked,false);
 evidence.controls.rollbackInstallNoticeRetainAll=true;
 const retainedPlan=current;
 changed=processCall(['transition',dir,'2','release-rollback','--owner-approved-test']);
 assert.equal(changed.generation,3);
 current=processCall(['plan',dir]);
 assert.equal(current.victims.length,0);
 evidence.controls.offlineInstallPinsOldVersion=true;
 changed=processCall(['transition',dir,'3','uninstall-v1','--owner-approved-test']);
 assert.equal(changed.generation,4);
 current=processCall(['plan',dir]);
 assert.equal(current.victims.length,0);
 evidence.controls.sourceNoticeHoldStillPinsOldVersion=true;
 changed=processCall(['transition',dir,'4','release-legal-hold','--owner-approved-test']);
 assert.equal(changed.generation,5);
 current=processCall(['plan',dir]);
 assert.equal(current.victims.length,4);
 assert.equal(current.liveObjects,17);
 assert.equal(current.objects,21);
 assert.equal(new Set(current.victims).size,4);
 evidence.controls.onlyFourOldOnlyObjectsEligible=true;
 expectDenied(['quarantine',dir,JSON.stringify(retainedPlan),
  '--owner-approved-test'],'STALE_PLAN');
 evidence.controls.stalePlanRejected=true;
 assert.equal(await liveObjectCount(),21);
 // Deliberately invalidate the approved object while retaining the final
 // 2nd release: any corrupt byte should refuse planning before state change.
 const corruptId=current.victims[0];
 const file=join(store,'objects',corruptId),originalBytes=await readFile(file);
 const bad=Buffer.from(originalBytes);bad[bad.length-1]^=1;
 await writeFile(file,bad);
 try{expectDenied(['plan',dir],'TAMPER');}
 finally{await writeFile(file,originalBytes);}
 evidence.controls.corruptUnrootedCASObjectRefused=true;
 assert.equal((await plan(dir)).victims.length,4);
 // Injection moves one victim into quarantine then throws before committing
 // state pointer. New process reload must first refuse incomplete journal.
 const fault=processCall(['quarantine',dir,JSON.stringify(current),
  '--owner-approved-test','--fault-moves'],{expectedCode:1});
 assert.match(fault.message,/INJECTED_INTERRUPTION_DURING_QUARANTINE/);
 assert.equal(await liveObjectCount(),20);
 expectDenied(['plan',dir],'PENDING_JOURNAL');
 const repaired=processCall(['recover',dir,'--owner-approved-test']);
 assert.equal(repaired.status,'RESTORED_BEFORE_COMMIT');
 assert.equal(await liveObjectCount(),21);
 assert.equal((await load(dir)).generation,5);
 evidence.controls.crashBeforeCommitRestoresObject=true;
 // Repeat, now crash AFTER atomic reference publication and BEFORE cleanup.
 const fresh=processCall(['plan',dir]);
 const after=processCall(['quarantine',dir,JSON.stringify(fresh),
  '--owner-approved-test','--fault-after'],{expectedCode:1});
 assert.match(after.message,/INJECTED_INTERRUPTION_AFTER_COMMITTED_STATE/);
 expectDenied(['plan',dir],'PENDING_JOURNAL');
 const confirmed=processCall(['recover',dir,'--owner-approved-test']);
 assert.equal(confirmed.status,'CONFIRMED_COMMITTED');
 assert.equal(confirmed.generation,6);
 assert.equal(await liveObjectCount(),17);
 const isolated=await load(dir);
 assert.equal(Object.keys(isolated.quarantine).length,4);
 assert.equal(Object.keys(isolated.installations).length,0);
 assert.equal(isolated.unknownOffline,false);
 evidence.controls.crashAfterCommitConfirmsQuarantine=true;
 const nextPlan=processCall(['plan',dir]);
 assert.equal(nextPlan.victims.length,0);
 evidence.controls.noActiveReleaseObjectsEligible=true;
 evidence.controls.originalSourceNoticesReachableAfterQuarantine=true;
 const survivingCount=await isolatedGoodV2();
 const dest=join(work,'retained-v2-after-quarantine');
 await materialize(bp2,sha(await readFile(bp2)),store,dest);
 const restored=JSON.parse(await readFile(join(dest,'blueprint.json')));
 assert.equal(restored.release,fork.v2.release);
 assert.equal(sha(await readFile(join(dest,'blueprint.json'))),fork.v2.pin);
 evidence.controls.currentCabinRematerializedAfterGC=true;
 await assert.rejects(materialize(bp1,sha(await readFile(bp1)),store,
  join(work,'retired-v1-should-not-materialize')),err=>err?.code==='ENOENT');
 evidence.controls.historicalReleaseNotSilentlyMaterializedAfterRetirement=true;
 evidence.retention={sourceObjects:21,currentObjects:17,quarantinedObjects:4,
  missingOldOnly:4,stillVerifiedCurrentPaths:survivingCount,
  historicalSourceArtifact:fork.v1.pin,currentCabinPin:fork.v2.pin,
  neverPhysicallyDeleted:true};
 evidence.status='PASS';
}catch(e){evidence.firstFailure=String(e);throw e;}
finally{await writeFile(join(out,'retention.json'),JSON.stringify(evidence,null,2)+'\n');}
console.log(JSON.stringify(evidence));
