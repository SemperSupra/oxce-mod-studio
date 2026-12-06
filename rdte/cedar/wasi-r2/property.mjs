// Deterministic property campaign for the separately versioned signed WIT contract.
// No generator-produced inputs can change between runs without code review.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as unsigned from '../wasi-r0/operations.mjs';
const [rootArg,outArg]=process.argv.slice(2);
assert.ok(rootArg&&outArg);
const root=resolve(rootArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const wasm=join(root,'component/signed-math.wasm');
const js=await import(pathToFileURL(join(root,'web/math.js')).href);
let seed=0x5eed1234;
const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
const pairs=[[0,0],[0xffffffff,0],[0,0xffffffff],[0x80000000,0],
 [0x80000000,1],[0x7fffffff,1],[0xffffffff,0xffffffff],
 [0xffe00000,0],[0xffdfffff,0]];
for(let i=0;i<512;i++)pairs.push([next(),next()]);
const result={scope:'SIGNED_WIT_DETERMINISTIC_PROPERTY_CAMPAIGN',seed:'0x5eed1234',
 total:pairs.length,wasmtimeChecks:0,nodeChecks:0,firstFailure:null,
 componentSource:'recompiled-original-explicit-s32-v0.2'};
for(let i=0;i<pairs.length;i++){
 const [a,b]=pairs[i],expected=unsigned.add(a,b);
 const actual=js.add(a|0,b|0)>>>0;result.nodeChecks++;
 if(actual!==expected&&!result.firstFailure)
  result.firstFailure={host:'jco-node',index:i,a,b,expected,actual};
 if(i<9||i%16===0){
  const invoked='add('+(a|0)+', '+(b|0)+')';
  const native=spawnSync('wasmtime',['run','--invoke',invoked,wasm],
   {encoding:'utf8',timeout:45000});
  const parsed=Number((native.stdout??'').match(/-?\d+/)?.[0]);
  const check=native.status===0?(parsed>>>0):null;result.wasmtimeChecks++;
  if(check!==expected&&!result.firstFailure)
   result.firstFailure={host:'wasmtime',index:i,a,b,expected,actual:check,
    status:native.status,stderr:String(native.stderr??'').slice(0,512)};
 }
}
const strings=['','Cedar','世界','\u0000','abc'.repeat(22000),'🚀'.repeat(100)]
 .map(value=>({len:value.length,equal:js.greet(value)===unsigned.greet(value)}));
result.strings=strings;result.result=(!result.firstFailure&&strings.every(x=>x.equal))?'PASS':'FAIL';
await writeFile(join(out,'property.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
assert.equal(result.result,'PASS','Signed WIT property or cross-host mismatch');
