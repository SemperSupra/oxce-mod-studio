// RDT&E: same immutable Cedar M2 release runs as original Go native application
// on each OS, and as WASIp2 on qualified Linux Wasmtime. Host launchers are
// borrowed verbatim from pinned independent M1 and N1 donor workcells.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,cp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execute as executeWasi} from '../bootstrap-m1/launch-wasi.mjs';
import {resolve as plan} from '../core.mjs';
const [siteArg,pin,nativeAdapter,outArg]=process.argv.slice(2);
assert.ok(siteArg&&pin&&nativeAdapter&&outArg,'Usage: exercise-m2.mjs SITE PIN PINNED_N1_LAUNCHER EVIDENCE');
const site=resolve(siteArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex');
const original=await readFile(join(site,'blueprint.json'));
assert.equal(sha(original),pin,'Independently supplied release pin differs');
const bp=JSON.parse(original),producer=JSON.parse(await readFile(join(site,'producer.json')));
assert.equal(producer.pin,pin);
assert.equal(bp.release,producer.release);
assert.equal(bp.profiles.length,8,'Expected exactly 8 target-specific profiles');
assert.deepEqual(bp.profiles.map(p=>p.id),[
 'browser.desktop','browser.touch','browser.diagnostic','wasi.command',
 'native.linux.amd64','native.win32.amd64','native.darwin.amd64','native.darwin.arm64']);
assert.equal(producer.donors.browserAndWasi,
 'bdd3622e3f9ca12cec7c09e6a576c27ee3f1b197f1df8c83f8296c63d54f86f0');
assert.equal(producer.donors.native,
 '6233e369808b985c54fc0ac6b1f45dd5da229540037fd28c4adbae9cfd59a141');
const {execute:executeNative}=await import(pathToFileURL(resolve(nativeAdapter)).href);
const os=process.platform,arch=process.arch==='x64'?'amd64':process.arch;
const expectedProfile='native.'+os+'.'+arch;
const receipt={scope:'CEDAR_M2_CROSS_HOST_ONE_RELEASE',status:'FAIL',
 profile:expectedProfile,release:bp.release,pin,
 native:{},wasi:null,controls:{}};
async function refusal(fn,code){
 await assert.rejects(fn,err=>code==='CAPABILITY'||code==='PROFILE'||code==='ADMISSION'?
  err?.code===code:String(err?.message).includes(code));
}
try{
 const native=await executeNative({site,pin});
 assert.equal(native.status,0,native.stderr);
 assert.equal(native.profile,expectedProfile);
 const expected='cedar-native:'+(os==='win32'?'windows':os)+':'+arch+':232';
 assert.equal(native.stdout.trim(),expected);
 assert.equal(native.release,bp.release);
 assert.equal(native.pin,pin);
 receipt.native={profile:native.profile,stdout:native.stdout.trim(),
  binarySha256:native.artifactSha256,durationMs:native.durationMs};
 receipt.controls.actualNativeTarget=true;
 await refusal(()=>executeNative({site,pin,profile:'wasi.command'}),'PROFILE');
 receipt.controls.nativeCannotRequestWasi=true;
 await refusal(()=>executeNative({site,pin,profile:'browser.desktop'}),'PROFILE');
 receipt.controls.nativeCannotRequestBrowser=true;
 await refusal(()=>executeNative({site,pin,withhold:['native']}),'CAPABILITY');
 receipt.controls.nativeCapabilityRemovalDenied=true;
 await refusal(()=>executeNative({site,pin:'0'.repeat(64)}),'CABIN_BLUEPRINT_PIN_MISMATCH');
 receipt.controls.nativePublisherPinDenied=true;
 // Real unrelated host capabilities never grant an unadmitted job.
 assert.throws(()=>plan(bp,{job:'cedar.wasi.run',profile:expectedProfile,
  host:['native','os:'+os,'arch:'+arch],
  admittedProfiles:[expectedProfile],admittedRelease:bp.release}),e=>e.code==='PROFILE');
 receipt.controls.crossJobRefused=true;
 if(os==='linux'){
  const wasi=await executeWasi({site,pin,mode:'compute'});
  assert.equal(wasi.code,0,wasi.stderr);
  assert.equal(wasi.stdout.trim(),'cedar-rust-compute:232');
  assert.equal(wasi.release,bp.release);
  assert.equal(wasi.pin,pin);
  receipt.wasi={profile:wasi.profile,stdout:wasi.stdout.trim(),
   sha256:wasi.componentSha256,host:wasi.wasmHostVersion};
  receipt.controls.actualWasiSameRelease=true;
  const noFile=await executeWasi({site,pin,mode:'read'});
  assert.notEqual(noFile.code,0);
  assert.match(noFile.stderr,/cedar-rust-read-denied/);
  receipt.controls.wasiFilesystemDenied=true;
  await refusal(()=>executeWasi({site,pin,profile:'native.linux.amd64'}),'PROFILE');
  receipt.controls.wasiCannotRequestNative=true;
  const location=join(out,'explicit-wasi-grant');
  await mkdir(location);
  await writeFile(join(location,'admitted.txt'),'allowed-resource\n');
  const yes=await executeWasi({site,pin,mode:'read',cwd:location,allowDir:true});
  assert.equal(yes.code,0);assert.equal(yes.stdout.trim(),'cedar-rust-file:allowed-resource');
  receipt.controls.wasiFileGrant=true;
 }
 // No running-app mutation; separate disposable copy used for corruption refusal.
 const temp=join(out,'deliberately-corrupted');
 await cp(site,temp,{recursive:true,errorOnExist:true,force:false});
 try{
  const path=bp.artifacts.find(x=>x.id==='artifact:'+expectedProfile).url;
  const file=join(temp,path),content=await readFile(file),fault=Buffer.from(content);
  fault[0]^=1;await writeFile(file,fault);
  await refusal(()=>executeNative({site:temp,pin}),'Native object hash mismatch');
  receipt.controls.corruptNativeRefused=true;
 }finally{await rm(temp,{recursive:true,force:true});}
 receipt.status='PASS';
}catch(e){receipt.firstFailure=String(e);throw e;}
finally{await writeFile(join(out,'actual-host.json'),JSON.stringify(receipt,null,2)+'\n');}
console.log(JSON.stringify(receipt));
