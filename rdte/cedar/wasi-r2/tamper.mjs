// Actual immutable component object corruption, no publication of bad destination.
import assert from 'node:assert/strict';
import {readFile,writeFile,rename,rm,lstat,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {materialize,sha} from '../../cabin-distribution/store.mjs';
const [bundleArg,outArg]=process.argv.slice(2);
const bundle=resolve(bundleArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const receipt=JSON.parse(await readFile(join(bundle,'receipt.json')));
const blueprint=JSON.parse(await readFile(join(bundle,'blueprint.json')));
const component=blueprint.artifacts.find(x=>x.url==='component/signed-math.wasm');
assert.ok(component);
const original=join(bundle,'store','objects',component.sha256);
const old=await readFile(original),wrong=Buffer.from(old);wrong[wrong.length-1]^=1;
const backup=original+'.test-backup';
await rename(original,backup);
try{
 await writeFile(original,wrong,{flag:'wx'});
 await assert.rejects(materialize(join(bundle,'blueprint.json'),receipt.blueprintSha256,
   join(bundle,'store'),join(out,'corrupted')), /Object digest mismatch/);
 await assert.rejects(lstat(join(out,'corrupted')),{code:'ENOENT'});
}finally{
 await rm(original,{force:true});await rename(backup,original);
}
assert.equal(sha(await readFile(original)),component.sha256);
const recovered=await materialize(join(bundle,'blueprint.json'),receipt.blueprintSha256,
  join(bundle,'store'),join(out,'recovered'));
assert.equal(recovered.published,true);
const report={scope:'ACTUAL_WASM_COMPONENT_CAS_TAMPER_AND_REPAIR',result:'PASS',
  componentSha256:component.sha256,corruptRefused:true,partialDestinationAbsent:true,
  exactObjectRestored:true,materializedAfterRepair:true};
await writeFile(join(out,'tamper.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
