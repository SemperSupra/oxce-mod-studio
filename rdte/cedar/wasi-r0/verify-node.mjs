// Compare original JavaScript, native Wasmtime and Jco/Node on WIT boundaries.
// Retain every first mismatch; never claim equivalent semantics by truncating tests.
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {writeFile,mkdir} from 'node:fs/promises';
import * as ordinary from './operations.mjs';
const [rootArg,evidenceArg]=process.argv.slice(2);
assert.ok(rootArg&&evidenceArg);
const root=resolve(rootArg),out=resolve(evidenceArg);
await mkdir(out,{recursive:true});
const component=await import(pathToFileURL(join(root,'web/math.js')).href);
const binary=join(root,'component/cedar-math.wasm');
const cases=[[0,0],[20,22],[4294967295,1],[0,4294967295],
 [4294967295,4294967295],[0,0x7fffffff],[0,0x80000000],
 [0,0xffdfffff],[0,0xffe00000],[0,0xffffffff],[0x80000000,1]];
const observed=[];
for(const [a,b] of cases){
 const reference=ordinary.add(a,b);
 let jsResult,jsError=null;
 try{jsResult=component.add(a,b);}catch(e){jsError=String(e);}
 const call='add('+a+', '+b+')';
 const native=spawnSync('wasmtime',['run','--invoke',call,binary],{encoding:'utf8',timeout:45000});
 const parsed=Number((native.stdout??'').trim().match(/\d+/)?.[0]);
 observed.push({a,b,reference,nodeJco:jsResult??null,nodeError:jsError,
  wasmtime:!native.error&&native.status===0&&Number.isFinite(parsed)?parsed:null,
  wasmtimeStatus:native.status,wasmtimeErr:String(native.stderr??'').slice(0,500),
  nativeAgrees:native.status===0&&parsed===reference,
  jcoAgrees:jsError===null&&jsResult===reference});
}
const strings=['Cedar','世界','',String.fromCodePoint(0x1f680)].map(name=>({
 name,expected:ordinary.greet(name),actual:component.greet(name)}));
const failures=observed.filter(row=>!row.nativeAgrees||!row.jcoAgrees);
const report={scope:'WIT_U32_BOUNDARY_HOST_DIFFERENTIAL',result:failures.length?'FAIL':'PASS',
 cases:observed,strings,firstMismatch:failures[0]??null};
await writeFile(join(out,'node-wasmtime-boundary.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({scope:report.scope,result:report.result,firstMismatch:report.firstMismatch,cases:observed.length}));
assert.deepEqual(strings.map(x=>x.actual),strings.map(x=>x.expected));
assert.equal(failures.length,0,'Typed u32 semantics differ; inspect independently retained per-host evidence');
