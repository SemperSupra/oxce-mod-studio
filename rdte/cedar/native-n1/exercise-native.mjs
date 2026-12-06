// Run real selected native binary on each free GitHub Actions host OS.
import assert from 'node:assert/strict';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execute} from './launch-native.mjs';
const [rootArg,outArg]=process.argv.slice(2);
assert.ok(rootArg&&outArg);
const root=resolve(rootArg),out=resolve(outArg);await mkdir(out,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex');
const prod=JSON.parse(await readFile(join(root,'producer.json')));
const bp=JSON.parse(await readFile(join(root,'blueprint.json')));
assert.equal(sha(await readFile(join(root,'blueprint.json'))),prod.pin);
assert.equal(bp.release,prod.release);
assert.equal(bp.profiles.length,4);
const current='native.'+process.platform+'.'+(process.arch==='x64'?'amd64':process.arch);
const report={scope:'CEDAR_NATIVE_GO_OS_MATRIX',host:current,status:'FAIL',controls:{},
 producerRelease:prod.release,pin:prod.pin,actual:{}};
try{
 const r=await execute({site:root,pin:prod.pin});
 assert.equal(r.status,0,r.stderr);
 const expected='cedar-native:'+(process.platform==='win32'?'windows':process.platform)+':'+
  (process.arch==='x64'?'amd64':process.arch)+':232';
 assert.equal(r.stdout.trim(),expected);
 assert.equal(r.profile,current);assert.equal(r.stagingRemoved,true);
 report.actual={stdout:r.stdout.trim(),sha256:r.artifactSha256,
  durationMs:r.durationMs,sourceExecutable:r.sourceExecutable};
 report.controls.nativeExactProfile=true;
 const existingEnv=process.env.CEDAR_NATIVE_TEST;
 process.env.CEDAR_NATIVE_TEST='host-secret-not-admitted';
 try{
  const noEnv=await execute({site:root,pin:prod.pin,mode:'env'});
  assert.notEqual(noEnv.status,0);
  assert.match(noEnv.stderr,/cedar-native-env-denied/);
  const yesEnv=await execute({site:root,pin:prod.pin,mode:'env',grantEnv:true});
  assert.equal(yesEnv.status,0);assert.equal(yesEnv.stdout.trim(),'cedar-native-env:admitted');
 }finally{
  if(existingEnv===undefined)delete process.env.CEDAR_NATIVE_TEST;
  else process.env.CEDAR_NATIVE_TEST=existingEnv;
 }
 report.controls.explicitEnvAllowedButNotAmbient=true;
 await assert.rejects(execute({site:root,pin:'0'.repeat(64)}),/CABIN_BLUEPRINT_PIN_MISMATCH/);
 report.controls.wrongPinRefused=true;
 await assert.rejects(execute({site:root,pin:prod.pin,withhold:['native']}),e=>e.code==='CAPABILITY');
 report.controls.missingNativeHostRefused=true;
 const wrong=['native.win32.amd64','native.linux.amd64','native.darwin.amd64']
  .find(x=>x!==current);
 assert.ok(wrong);
 await assert.rejects(execute({site:root,pin:prod.pin,profile:wrong}),e=>e.code==='CAPABILITY');
 report.controls.wrongPlatformRefused=true;
 await assert.rejects(execute({site:root,pin:prod.pin,profile:'browser.desktop'}),e=>e.code==='PROFILE');
 report.controls.crossTargetRefused=true;
 const bad=join(out,'corrupted');
 await cp(root,bad,{recursive:true,errorOnExist:true,force:false});
 const name=prod.targets.find(x=>x.name===current).file,path=join(bad,'native',name);
 const bytes=await readFile(path);const changed=Buffer.from(bytes);changed[0]^=1;
 await writeFile(path,changed);
 await assert.rejects(execute({site:bad,pin:prod.pin}),/Native object hash mismatch/);
 report.controls.tamperRefused=true;
 report.status='PASS';
}catch(e){report.firstFailure=String(e);throw e;}
finally{await writeFile(join(out,'native-host.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({...report,producerRelease:undefined,pin:undefined}));
