// Independent matrix barrier: compare complete producer payload identity across
// three real OS build hosts rather than merely observing equal binary hashes.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const [rootArg,outArg]=process.argv.slice(2);
assert.ok(rootArg&&outArg);
const root=resolve(rootArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const hosts=[
 {name:'linux-amd64',profile:'native.linux.amd64'},
 {name:'windows-amd64',profile:'native.win32.amd64'},
 {name:'macos',profile:'native.darwin.arm64'}
];
const data=[];
for(const host of hosts){
 const folder=join(root,'cedar-native-n1-'+host.name+'-evidence');
 const payload=await readFile(join(folder,'producer.json'));
 const producer=JSON.parse(payload);
 const hostRun=JSON.parse(await readFile(join(folder,'native-host.json')));
 const consoleReceipt=JSON.parse(await readFile(join(folder,'producer-console.json')));
 assert.equal(hostRun.status,'PASS');
 assert.equal(hostRun.host,host.profile);
 assert.equal(hostRun.producerRelease,producer.release);
 assert.equal(hostRun.pin,producer.pin);
 assert.deepEqual(hostRun.controls,{
  nativeExactProfile:true,explicitEnvAllowedButNotAmbient:true,
  wrongPinRefused:true,missingNativeHostRefused:true,
  wrongPlatformRefused:true,crossTargetRefused:true,tamperRefused:true
 });
 assert.equal(hostRun.actual.sourceExecutable,false,
  'CAS object unexpectedly retained executable mode: review host boundary');
 assert.equal(consoleReceipt.hostProvenance.sourceLFNormalizedSha256,
  producer.sourceLFNormalizedSha256);
 data.push({host,producer,payload,run:hostRun,
  hostProvenance:consoleReceipt.hostProvenance});
}
for(const item of data.slice(1)){
 assert.deepEqual(item.payload,data[0].payload,
  'Native Cabin metadata differs across independent build hosts');
 assert.deepEqual(item.producer.targets,data[0].producer.targets);
 assert.equal(item.producer.release,data[0].producer.release);
 assert.equal(item.producer.pin,data[0].producer.pin);
}
const sha=b=>createHash('sha256').update(b).digest('hex');
const result={scope:'CEDAR_NATIVE_CROSS_HOST_REPRODUCIBILITY',
 status:'PASS',hosts:data.map(x=>({
  host:x.host.name,profile:x.host.profile,goVersion:x.hostProvenance.fullGoVersion,
  rawSourceSha256:x.hostProvenance.rawSourceSha256,
  sourceHadCRLF:x.hostProvenance.sourceHadCRLF,
  licenseHadCRLF:x.hostProvenance.licenseHadCRLF,
  sourceNormalizedSha256:x.hostProvenance.sourceLFNormalizedSha256,
  nativeElapsedMs:x.run.actual.durationMs
 })),
 identicalCabinProducerBytes:true,
 producerSha256:sha(data[0].payload),
 release:data[0].producer.release,pin:data[0].producer.pin,
 targetBinaries:data[0].producer.targets.map(x=>({
  profile:x.name,sha256:x.sha256,bytes:x.size
 })),
 noNativeInstallerOrSandboxClaim:true};
await writeFile(join(out,'cross-host.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
