import assert from 'node:assert/strict';
import test from 'node:test';
import {createSupervisor} from './supervisor.mjs';
function fixture(factory=createSupervisor){
 let now=100;
 const manifest={schema:1,release:'fixture',artifacts:[{id:'a',url:'a.mjs',size:1,sha256:'a'.repeat(64)}],
  components:[{id:'a',requires:[],artifacts:['a']}],profiles:[{id:'p',job:'run',requires:['cap'],roots:['a']}]};
 const options={job:'run',admittedRelease:'fixture',admittedProfiles:['p']};
 const requirements=[{id:'cap',level:'verified',oracle:'fixture-v1'}];
 const receipts=[{id:'cap',scope:'session',oracle:'fixture-v1',observed:90,expires:110,advertised:true,authorized:true,operational:true,verified:true}];
 const s=factory({manifest,options,requirements,scope:'session',clock:()=>now});
 s.replaceEvidence(receipts);
 return {s,manifest,options,requirements,receipts,time:n=>{now=n}};
}
test('same-profile artifact mutation cannot change the originally proposed closure',()=>{
 const f=fixture(),p=f.s.propose();
 f.manifest.artifacts[0].sha256='b'.repeat(64);
 f.manifest.artifacts[0].url='changed.mjs';
 assert.deepEqual(f.s.commit(p,'p'),p.plan);
 assert.equal(f.s.current().state,'ADMITTED');
});
test('caller mutation cannot change admitted profiles or capability requirements',()=>{
 const f=fixture(),p=f.s.propose();
 f.options.admittedProfiles.length=0;
 f.requirements[0].oracle='changed';
 assert.deepEqual(f.s.commit(p,'p'),p.plan);
});
test('forged proposal with a matching epoch/profile is denied',()=>{
 const f=fixture(),p=f.s.propose();
 assert.throws(()=>f.s.commit({epoch:p.epoch,plan:{profile:'p'}},'p'),/proposal/);
 assert.equal(f.s.current().state,'UNINITIALIZED');
});
test('proposal from another supervisor is denied',()=>{
 const a=fixture(),b=fixture();
 assert.throws(()=>a.s.commit(b.s.propose(),'p'),/proposal/);
 assert.equal(a.s.current().state,'UNINITIALIZED');
});
test('replay and sibling proposal after successful commit are denied',()=>{
 const f=fixture(),p=f.s.propose(),other=f.s.propose();
 assert.deepEqual(f.s.commit(p,'p'),p.plan);
 assert.throws(()=>f.s.commit(p,'p'),/proposal/);
 assert.throws(()=>f.s.commit(other,'p'),/stale proposal/);
});
test('expiration and evidence replacement still invalidate outstanding proposals',()=>{
 const f=fixture(),p=f.s.propose();
 f.time(111);assert.throws(()=>f.s.commit(p,'p'));
 f.time(100);f.s.replaceEvidence(f.receipts);
 assert.throws(()=>f.s.commit(p,'p'),/stale proposal/);
 const q=f.s.propose();
 assert.throws(()=>f.s.commit(q,'wrong'));
 assert.deepEqual(f.s.commit(q,'p'),q.plan);
 f.time(111);assert.equal(f.s.current().state,'BLOCKED');
});
test('receipt input detached from caller',()=>{
 const f=fixture();f.receipts[0].verified=false;
 assert.equal(f.s.propose().plan.profile,'p');
});
