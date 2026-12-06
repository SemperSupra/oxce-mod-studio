// Real WASI host-bootstrap/permission and cross-profile refusal journey.
import assert from 'node:assert/strict';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execute,sha} from './launch-wasi.mjs';
import {resolve as coreResolve} from '../core.mjs';
const [rootArg,outArg]=process.argv.slice(2);
assert.ok(rootArg&&outArg,'Usage: exercise-host.mjs RESTORED_MIXED_CABIN EVIDENCE');
const root=resolve(rootArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const producer=JSON.parse(await readFile(join(root,'producer.json')));
const blueprint=JSON.parse(await readFile(join(root,'blueprint.json')));
const entry=(await readFile(join(root,'entry.mjs'))).toString('utf8');
assert.equal(producer.release,blueprint.release);
assert.equal(sha(await readFile(join(root,'blueprint.json'))),producer.pin);
assert.ok(entry.includes("const pin='"+producer.pin+"';"),'Browser and WASI root do not share one verified Blueprint');
assert.deepEqual(blueprint.profiles.map(x=>x.id),
 ['browser.desktop','browser.touch','browser.diagnostic','wasi.command']);
const report={scope:'ACTUAL_MIXED_BROWSER_WASI_CABIN_HOST',status:'FAIL',
 release:producer.release,pin:producer.pin,controls:{}};
async function refusal(options,code){
 await assert.rejects(execute({site:root,pin:producer.pin,...options}),err=>{
  if(code==='CAPABILITY'||code==='ADMISSION'||code==='PROFILE')return err.code===code;
  return String(err.message).includes(code);
 });
}
try{
 const plain=await execute({site:root,pin:producer.pin,mode:'compute'});
 assert.equal(plain.code,0);assert.equal(plain.stdout.trim(),'cedar-rust-compute:232');
 assert.equal(plain.profile,'wasi.command');assert.equal(plain.release,blueprint.release);
 report.compute={stdout:plain.stdout.trim(),sha256:plain.componentSha256,host:plain.wasmHostVersion};
 const dir=join(out,'explicit-admitted-data');await mkdir(dir);
 await writeFile(join(dir,'admitted.txt'),'allowed-resource\n');
 const noFile=await execute({site:root,pin:producer.pin,mode:'read',cwd:dir});
 assert.notEqual(noFile.code,0,'Denied filesystem was admitted');assert.match(noFile.stderr,/cedar-rust-read-denied/);
 report.filesystemDeniedExit=noFile.code;
 const yesFile=await execute({site:root,pin:producer.pin,mode:'read',cwd:dir,allowDir:true});
 assert.equal(yesFile.code,0);assert.equal(yesFile.stdout.trim(),'cedar-rust-file:allowed-resource');
 report.controls.filesystemFailClosedAndGranted=true;
 const noEnv=await execute({site:root,pin:producer.pin,mode:'env'});
 assert.notEqual(noEnv.code,0,'Denied environment was admitted');assert.match(noEnv.stderr,/cedar-rust-env-denied/);
 report.environmentDeniedExit=noEnv.code;
 const yesEnv=await execute({site:root,pin:producer.pin,mode:'env',allowEnv:true});
 assert.equal(yesEnv.code,0);assert.equal(yesEnv.stdout.trim(),'cedar-rust-env:admitted');
 report.controls.environmentFailClosedAndGranted=true;
 await refusal({profile:'browser.desktop'},'PROFILE');report.controls.wasiCannotSelectBrowser=true;
 await refusal({withhold:['wasi:p2']},'CAPABILITY');report.controls.absentWasiCapabilityDenied=true;
 await refusal({withhold:['wasmtime:48']},'CAPABILITY');report.controls.absentQualifiedHostDenied=true;
 await assert.rejects(execute({site:root,pin:'0'.repeat(64)}),/CABIN_BLUEPRINT_PIN_MISMATCH/);
 report.controls.wrongPublisherPinDenied=true;
 assert.throws(()=>coreResolve(blueprint,{job:'cedar.bootstrap',profile:'wasi.command',
  host:['browser','javascript-esm'],admittedProfiles:['browser.desktop'],
  admittedRelease:blueprint.release}),e=>e.code==='PROFILE');
 report.controls.browserCannotSelectWasi=true;
 const bad=join(out,'corrupted-cabin');
 await cp(root,bad,{recursive:true,errorOnExist:true,force:false});
 const name=join(bad,'component/cedar-command.wasm');
 const original=await readFile(name),wrong=Buffer.from(original);wrong[wrong.length-1]^=1;
 await writeFile(name,wrong);
 await assert.rejects(execute({site:bad,pin:producer.pin}),/WASI_ARTIFACT_DIGEST_MISMATCH/);
 report.controls.tamperedWasiBinaryDenied=true;
 await writeFile(name,original);
 const witPath=join(bad,'interfaces/wasi-command.wit');
 const wit=await readFile(witPath);
 await writeFile(witPath,Buffer.concat([wit,Buffer.from('\nforged WIT')]));
 await assert.rejects(execute({site:bad,pin:producer.pin}),/WASI_ARTIFACT_(SIZE|DIGEST)_MISMATCH/);
 report.controls.tamperedWitDenied=true;
 report.status='PASS';
}catch(e){report.firstFailure=String(e);throw e;}
finally{await writeFile(join(out,'host.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
