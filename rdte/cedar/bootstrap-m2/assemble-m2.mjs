// Cedar M2: one exact publisher Blueprint with Browser, WASI and native profiles.
// Reuse admitted M1/N1 producers; no new resolver, package format or runtime.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp,copyFile,mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {resolve as plan} from '../core.mjs';
const [m1Arg,n1Arg,outArg]=process.argv.slice(2);
assert.ok(m1Arg&&n1Arg&&outArg,'Usage: assemble-m2.mjs PINNED_M1 PINNED_N1 OUTPUT_SITE');
const m1=resolve(m1Arg),n1=resolve(n1Arg),out=resolve(outArg);
const sha=b=>createHash('sha256').update(b).digest('hex');
const originalM1=JSON.parse(await readFile(join(m1,'producer.json')));
const originalN1=JSON.parse(await readFile(join(n1,'producer.json')));
const m1Raw=await readFile(join(m1,'blueprint.json'));
const n1Raw=await readFile(join(n1,'blueprint.json'));
assert.equal(sha(m1Raw),originalM1.pin,'M1 producer/Blueprint identity mismatch');
assert.equal(sha(n1Raw),originalN1.pin,'N1 producer/Blueprint identity mismatch');
assert.equal(originalM1.pin,'bdd3622e3f9ca12cec7c09e6a576c27ee3f1b197f1df8c83f8296c63d54f86f0','M1 donor outside admitted baseline');
assert.equal(originalN1.pin,'6233e369808b985c54fc0ac6b1f45dd5da229540037fd28c4adbae9cfd59a141','N1 donor outside admitted baseline');
const wasm=JSON.parse(m1Raw),native=JSON.parse(n1Raw);
assert.deepEqual(wasm.profiles.map(x=>x.id),[
 'browser.desktop','browser.touch','browser.diagnostic','wasi.command']);
assert.deepEqual(native.profiles.map(x=>x.id),[
 'native.linux.amd64','native.win32.amd64','native.darwin.amd64','native.darwin.arm64']);
assert.equal(wasm.artifacts.find(a=>a.id==='artifact:wasi-command').sha256,
 '9462bc1b0b01f9ba92040fe8c3b6a489d4cdda8d61f13d22504ba377d231d6ef');
const expectedN1=new Map([
 ['native.linux.amd64','9cea7d20fc08870533f638710d98eea763d9b2515a80c5b1ab696b48361a8dd4'],
 ['native.win32.amd64','e07489eb54002a631afb5cfe0d300551c7e0cf83427541428cce849e7b04d552'],
 ['native.darwin.amd64','e452eedf61f39bb103883449f580d09cbffaad1e4d746c0e316a50d47c71500d'],
 ['native.darwin.arm64','1437ef1752729b07412ebad84c9b1e6edf6c9ed56bf364a28c1f645931a129af']
]);
for(const [profile,digest] of expectedN1){
 assert.equal(native.artifacts.find(a=>a.id==='artifact:'+profile)?.sha256,digest,
  'Native donor output no longer matches separately qualified N1: '+profile);
}
const oldLicense=native.artifacts.find(x=>x.id==='artifact:license');
assert.ok(oldLicense&&oldLicense.url==='LICENSE');
await cp(m1,out,{recursive:true,errorOnExist:true,force:false});
await cp(join(n1,'native'),join(out,'native'),{recursive:true,errorOnExist:true,force:false});
await mkdir(join(out,'licenses'),{recursive:true});
await copyFile(join(n1,'LICENSE'),join(out,'licenses/native-go.LICENSE'));
const newLicense={...oldLicense,id:'artifact:native-license',
 url:'licenses/native-go.LICENSE'};
const additions=[...native.artifacts.filter(a=>a.id!=='artifact:license'),newLicense];
for(const artifact of additions){
 const data=await readFile(join(out,artifact.url));
 assert.equal(data.length,artifact.size,'Native source material mismatch');
 assert.equal(sha(data),artifact.sha256,'Native hash mismatch: '+artifact.url);
}
const artifacts=[...wasm.artifacts,...additions];
const release='cedar:sha256:'+sha(JSON.stringify(artifacts));
const manifest={schema:1,release,artifacts,
 components:[...wasm.components,...native.components.map(c=>({
  ...c,artifacts:c.artifacts.map(id=>id==='artifact:license'?'artifact:native-license':id)}))],
 profiles:[...wasm.profiles,...native.profiles]};
assert.equal(new Set(manifest.artifacts.map(a=>a.id)).size,manifest.artifacts.length);
assert.equal(new Set(manifest.profiles.map(p=>p.id)).size,manifest.profiles.length);
assert.equal(new Set(manifest.components.map(c=>c.id)).size,manifest.components.length);
for(const p of manifest.profiles){
 const host=p.id.startsWith('browser.')?['browser','javascript-esm','touch']:
  p.id==='wasi.command'?['wasi:p2','component-model','wasmtime:48']:
  ['native','os:'+p.id.split('.')[1],'arch:'+p.id.split('.')[2]];
 const request=plan(manifest,{job:p.job,profile:p.id,host,
  admittedProfiles:[p.id],admittedRelease:release});
 assert.ok(request.artifacts.length>0&&request.profile===p.id);
}
assert.throws(()=>plan(manifest,{job:'cedar.native.run',profile:'wasi.command',
 host:['native','os:linux','arch:amd64'],admittedProfiles:['wasi.command'],
 admittedRelease:release}),e=>e.code==='PROFILE');
assert.throws(()=>plan(manifest,{job:'cedar.bootstrap',profile:'native.linux.amd64',
 host:['browser','javascript-esm'],admittedProfiles:['native.linux.amd64'],
 admittedRelease:release}),e=>e.code==='PROFILE');
const rendered=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
const pin=sha(rendered);
await writeFile(join(out,'blueprint.json'),rendered);
const entry=await readFile(join(out,'entry.mjs'),'utf8');
const before="const pin='"+originalM1.pin+"';";
assert.equal(entry.split(before).length,2,'Old M1 browser trusted pin missing');
await writeFile(join(out,'entry.mjs'),entry.replace(before,"const pin='"+pin+"';"));
const receipt={scope:'CEDAR_M2_ONE_RELEASE_THREE_HOST_ENTRY_FAMILIES',
 schema:1,release,pin,donors:{
  browserAndWasi:originalM1.pin,native:originalN1.pin},
 profiles:manifest.profiles.map(p=>p.id),nativeSourceProfiles:[...expectedN1.keys()],
 originalWasiArtifactSha256:wasm.artifacts.find(a=>a.id==='artifact:wasi-command').sha256,
 nativeOriginalHashes:Object.fromEntries(expectedN1),
 nativeNoticeSha256:newLicense.sha256,
 executionEntrypoints:{
  browser:'entry.mjs',wasi:'externally admitted bootstrap-m1/launch-wasi.mjs',
  native:'externally admitted native-n1/launch-native.mjs'},
 signing:'NOT_QUALIFIED',publisherReleaseAcceptance:'NOT_GRANTED',
 identityPolicy:'exact authenticated CI producer output plus host separately supplied pin',
 universalExecutable:false};
await writeFile(join(out,'producer.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt));
