// Actual Cedar resolver and immutable store; no duplicate manifest schema.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve as pathResolve,join} from 'node:path';
import {inventoryEvoForge} from '../inventory-evoforge.mjs';
import {resolve as select} from '../core.mjs';
import {pack,materialize,sha} from '../../cabin-distribution/store.mjs';
const [kind,distRoot,evidenceDir]=process.argv.slice(2);
assert.ok(['wasi-cli','typed-component'].includes(kind));
assert.ok(distRoot&&evidenceDir);
const root=pathResolve(distRoot),out=pathResolve(evidenceDir);
await mkdir(out,{recursive:true});
const entries=await inventoryEvoForge(root);
const binary=kind==='wasi-cli'?'bin/cedar-command.wasm':'component/cedar-math.wasm';
const interfaceFile=kind==='wasi-cli'?'interfaces/wasi-command.wit':'interfaces/cedar-math.wit';
const lookup=new Map(entries.map(row=>[row.path,row]));
assert.ok(lookup.has(binary)&&lookup.has(interfaceFile)&&lookup.has('LICENSE'));
const bytes=await readFile(join(root,binary));
assert.equal(bytes.subarray(0,8).toString('hex'),'0061736d0d000100','Not a WebAssembly Component');
assert.equal(bytes.length,lookup.get(binary).size);
assert.equal(sha(bytes),lookup.get(binary).sha256);
const interfaces=(await readFile(join(root,interfaceFile))).toString();
if(kind==='wasi-cli')assert.match(interfaces,/wasi:cli/i);
else {assert.match(interfaces,/add:\s*func/);assert.match(interfaces,/greet:\s*func/);}
const requirements=kind==='wasi-cli'?['wasi:p2','component-model','wasmtime:48']:
  ['component-model','wit:cedar.math.v0.1.0'];
const release='cedar.wasm:sha256:'+sha(JSON.stringify(entries));
const artifacts=entries.map((row,i)=>({
  id:'wasm:artifact:'+i,url:row.path,sha256:row.sha256,size:row.size
}));
const manifest={schema:1,release,artifacts,
  components:[{id:'wasm:component',requires:[],artifacts:artifacts.map(row=>row.id)}],
  profiles:[{id:kind,job:'cedar.wasm.run',requires:requirements,roots:['wasm:component']}]};
const options={job:'cedar.wasm.run',profile:kind,admittedRelease:release,
  admittedProfiles:[kind],host:requirements};
const plan=select(manifest,options);
assert.equal(plan.artifacts.length,entries.length);
assert.throws(()=>select(manifest,{...options,host:[]}),e=>e.code==='CAPABILITY');
assert.throws(()=>select(manifest,{...options,admittedProfiles:[]}),e=>e.code==='ADMISSION');
assert.throws(()=>select(manifest,{...options,admittedRelease:'stale'}),e=>e.code==='ADMISSION');
const store=join(out,'objects'),fullBlueprint=join(out,'blueprint.json'),dst=join(out,'restored');
const packed=await pack(root,store,fullBlueprint);
assert.equal(packed.paths,entries.length);
const unpacked=await materialize(fullBlueprint,packed.blueprintSha256,store,dst);
assert.equal(unpacked.verifiedObjects,packed.newObjects);
await assert.rejects(materialize(fullBlueprint,'0'.repeat(64),store,join(out,'wrong-pin')), /Blueprint pin mismatch/);
const after=await inventoryEvoForge(dst);
assert.deepEqual(after,entries,'Restored artifacts differ from actual emitted build');
await writeFile(join(out,'component-blueprint.json'),JSON.stringify(manifest,null,2)+'\n');
const report={scope:'CEDAR_ACTUAL_WASM_COMPONENT_CONSUMER',kind,release,
  componentSha256:lookup.get(binary).sha256,componentBytes:lookup.get(binary).size,
  paths:entries.length,logicalBytes:plan.materializedBytes,uniqueBytes:plan.uniqueBytes,
  fullBlueprintSha256:packed.blueprintSha256,restored:true,
  negativeHostCapability:true,negativeAdmission:true,negativeWrongPin:true,
  claims:{signedRelease:false,productAcceptance:false,hostResourceGranted:false}};
await writeFile(join(out,'receipt.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
