// Cedar M3: two independently pinned releases from the exact published M2 RDT&E
// Cabin; only one disposable, public, unprivileged desktop shim is altered.
// Original content-addressed Cedar pack/materialize is the storage substrate.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pack,materialize,sha} from '../../cabin-distribution/store.mjs';
import {resolve as plan} from '../core.mjs';
const [sourceArg,siteRootArg,workArg,evidenceArg]=process.argv.slice(2);
assert.ok(sourceArg&&siteRootArg&&workArg&&evidenceArg,
 'Usage: fork.mjs QUALIFIED_M2 CANDIDATES WORK EVIDENCE');
const source=resolve(sourceArg),siteRoot=resolve(siteRootArg);
const work=resolve(workArg),evidence=resolve(evidenceArg);
await mkdir(siteRoot,{recursive:true});
await mkdir(work,{recursive:true});await mkdir(evidence,{recursive:true});
const originalRaw=await readFile(join(source,'blueprint.json'));
const originalPin=sha(originalRaw);
assert.equal(originalPin,'5e41b66455c8ee3c63819a65296c06ccfb08e7c4ea377860ab5837b3ea34fd0e',
 'Source M2 release pin not independently admitted');
const before=JSON.parse(originalRaw);
assert.equal(before.release,'cedar:sha256:a85ac3883590405c43a4d581b7514feb86d5685e4dd9aff67bd57adf87de229d');
assert.equal(before.profiles.length,8);
const sourceProducer=JSON.parse(await readFile(join(source,'producer.json')));
assert.equal(sourceProducer.pin,originalPin);
const first=join(siteRoot,'v1'),second=join(siteRoot,'v2');
await cp(source,first,{recursive:true,errorOnExist:true,force:false});
await cp(source,second,{recursive:true,errorOnExist:true,force:false});
const oldDesktop=before.artifacts.find(x=>x.id==='artifact:desktop');
assert.ok(oldDesktop&&oldDesktop.url==='shims/desktop.mjs');
const oldShim=await readFile(join(second,oldDesktop.url));
assert.equal(sha(oldShim),oldDesktop.sha256);
const nextShim=Buffer.concat([oldShim,Buffer.from('\n// Cedar M3 release-2 harmless original-source build variation.\\n')]);
await writeFile(join(second,oldDesktop.url),nextShim);
const artifacts=before.artifacts.map(x=>x.id==='artifact:desktop'?
 {...x,sha256:sha(nextShim),size:nextShim.length}:x);
const release='cedar:sha256:'+sha(JSON.stringify(artifacts));
assert.notEqual(release,before.release);
const next={...before,release,artifacts};
const rendered=Buffer.from(JSON.stringify(next,null,2)+'\n');
const pin=sha(rendered);
await writeFile(join(second,'blueprint.json'),rendered);
const entry=await readFile(join(second,'entry.mjs'),'utf8');
const needle="const pin='"+originalPin+"';";
assert.equal(entry.split(needle).length,2,'Exact old entry pin missing');
await writeFile(join(second,'entry.mjs'),entry.replace(needle,"const pin='"+pin+"';"));
const producer={...sourceProducer,
 scope:'CEDAR_M3_IMMUTABLE_SECOND_RELEASE',release,pin,
 parentRelease:before.release,parentPin:originalPin,
 changedArtifact:'artifact:desktop',
 publisherAcceptance:'TEST_ONLY_NO_SIGNED_RELEASE',
 channelTrust:'NOT_TUF'};
await writeFile(join(second,'producer.json'),JSON.stringify(producer,null,2)+'\n');
assert.equal(sha(await readFile(join(first,'blueprint.json'))),originalPin,
 'Original release identity modified by candidate staging');
for(const row of next.artifacts){
 const original=before.artifacts.find(x=>x.id===row.id);
 assert.ok(original);
 if(row.id!=='artifact:desktop'){
  assert.deepEqual(row,original,'Unrelated WASI/native or source artifact modified');
  const bytes=await readFile(join(second,row.url));
  assert.equal(bytes.length,row.size);
  assert.equal(sha(bytes),row.sha256);
 }
}
for(const p of next.profiles){
 const host=p.id.startsWith('browser.')?['browser','javascript-esm','touch']:
  p.id==='wasi.command'?['wasi:p2','component-model','wasmtime:48']:
  ['native','os:'+p.id.split('.')[1],'arch:'+p.id.split('.')[2]];
 assert.equal(plan(next,{job:p.job,profile:p.id,host,
  admittedProfiles:[p.id],admittedRelease:release}).profile,p.id);
}
const store=join(work,'shared-store');
const firstPacked=await pack(first,store,join(work,'full-v1-blueprint.json'));
const secondPacked=await pack(second,store,join(work,'full-v2-blueprint.json'));
assert.ok(firstPacked.newObjects>0&&secondPacked.newObjects>0);
assert.ok(secondPacked.newObjects<=4,'Unexpected changes to inactive artifacts');
assert.ok(secondPacked.newBytes<40000,'Release update requires unexpectedly large new objects');
assert.ok(secondPacked.reusedObjects>=13,'Unchanged immutable objects not reused');
await mkdir(join(work,'staged'),{recursive:true});
await materialize(join(work,'full-v1-blueprint.json'),firstPacked.blueprintSha256,
 store,join(work,'staged','v1'));
await materialize(join(work,'full-v2-blueprint.json'),secondPacked.blueprintSha256,
 store,join(work,'staged','v2'));
assert.equal(sha(await readFile(join(work,'staged','v1','blueprint.json'))),originalPin);
assert.equal(sha(await readFile(join(work,'staged','v2','blueprint.json'))),pin);
const report={scope:'CEDAR_M3_TWO_IMMUTABLE_RELEASES_SHARED_CAS',status:'PASS',
 v1:{release:before.release,pin:originalPin,shimSha256:oldDesktop.sha256},
 v2:{release,pin,shimSha256:sha(nextShim)},changedArtifact:'artifact:desktop',
 sharedStore:{baseObjects:firstPacked.newObjects,
 secondNewObjects:secondPacked.newObjects,
 secondReusedObjects:secondPacked.reusedObjects,
 secondNewBytes:secondPacked.newBytes,
 baseUniqueBytes:firstPacked.uniqueBytes,
 secondUniqueBytes:secondPacked.uniqueBytes},
 wasmNativeArtifactsUnchanged:true,licenseAndSourceNoticesPreserved:true,
 originalReleaseNotModified:true,rolloutController:'TEST_PREVIEW_ONLY_NOT_SIGNED'};
await writeFile(join(evidence,'fork.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
