// Existing Cedar core and content-addressed tooling on a new WIT version.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve as pathResolve} from 'node:path';
import {inventoryEvoForge} from '../inventory-evoforge.mjs';
import {resolve as resolveCedar} from '../core.mjs';
import {pack,materialize,sha} from '../../cabin-distribution/store.mjs';
const [distPath,outPath]=process.argv.slice(2);
assert.ok(distPath&&outPath);
const root=pathResolve(distPath),out=pathResolve(outPath);
await mkdir(out,{recursive:true});
const records=await inventoryEvoForge(root),byPath=new Map(records.map(f=>[f.path,f]));
const binary=byPath.get('component/signed-math.wasm');
assert.ok(binary&&byPath.has('interfaces/actual.wit')&&byPath.has('LICENSE'));
const bytes=await readFile(join(root,binary.path));
assert.equal(bytes.subarray(0,8).toString('hex'),'0061736d0d000100');
const wit=(await readFile(join(root,'interfaces/actual.wit'),'utf8'));
assert.match(wit,/add:\s*func\(a:\s*s32,\s*b:\s*s32\)\s*->\s*s32/);
assert.match(wit,/greet:\s*func/);
const deps=['component-model','wit:cedar.math.v0.2.0'];
const release='cedar.wasm:sha256:'+sha(JSON.stringify(records));
const artifacts=records.map((f,i)=>({id:'artifact:'+i,url:f.path,sha256:f.sha256,size:f.size}));
const blueprint={schema:1,release,artifacts,
 components:[{id:'signed-math',requires:[],artifacts:artifacts.map(x=>x.id)}],
 profiles:[{id:'typed-s32',job:'cedar.wasm.run',requires:deps,roots:['signed-math']}]};
const opts={job:'cedar.wasm.run',profile:'typed-s32',admittedRelease:release,
  admittedProfiles:['typed-s32'],host:deps};
assert.equal(resolveCedar(blueprint,opts).artifacts.length,records.length);
assert.throws(()=>resolveCedar(blueprint,{...opts,host:['component-model','wit:cedar.math.v0.1.0']}),e=>e.code==='CAPABILITY');
assert.throws(()=>resolveCedar(blueprint,{...opts,admittedProfiles:[]}),e=>e.code==='ADMISSION');
const receipt=await pack(root,join(out,'store'),join(out,'blueprint.json'));
await materialize(join(out,'blueprint.json'),receipt.blueprintSha256,join(out,'store'),join(out,'restored'));
assert.deepEqual(await inventoryEvoForge(join(out,'restored')),records);
const report={scope:'CEDAR_EXPLICIT_SIGNED_WIT_V0_2',status:'PASS',componentSha256:binary.sha256,
 byteSize:binary.size,release,blueprintSha256:receipt.blueprintSha256,
 language:'JavaScript componentize-js',interface:'cedar:math@0.2.0',
 negativeOldWitVersion:true,negativeUnadmittedProfile:true,
 binaryAndFinalArtifactsVerified:true};
await writeFile(join(out,'receipt.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
