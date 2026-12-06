// Original uint32 arithmetic oracle versus explicitly signed WIT transport.
// All 32-bit values converted to signed ABI and back. No 0.1.0 compatibility claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve as pathResolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as unsigned from '../wasi-r0/operations.mjs';
const [rootArg,outArg]=process.argv.slice(2);
const root=pathResolve(rootArg),out=pathResolve(outArg);
await mkdir(out,{recursive:true});
const wasm=join(root,'component/signed-math.wasm');
const js=await import(pathToFileURL(join(root,'web/math.js')).href);
const matrix=[[0,0],[20,22],[4294967295,1],[0,4294967295],
 [4294967295,4294967295],[0,2147483647],[0,2147483648],
 [0,4292870143],[0,4292870144],[0,4294967295],[2147483648,1]];
const observed=[];
for(const [a,b] of matrix){
 const expected=unsigned.add(a,b);
 const signedA=a|0,signedB=b|0;
 const nodeResult=js.add(signedA,signedB)>>>0;
 const invoked='add('+signedA+', '+signedB+')';
 const native=spawnSync('wasmtime',['run','--invoke',invoked,wasm],
   {encoding:'utf8',timeout:45000});
 const parsed=Number((native.stdout??'').match(/-?\d+/)?.[0]);
 const actual=native.status===0?(parsed>>>0):null;
 observed.push({a,b,signedA,signedB,expected,nodeResult,wasmtimeResult:actual,
  nativeCode:native.status,nodeAgrees:nodeResult===expected,
  nativeAgrees:actual===expected,stderr:String(native.stderr??'').slice(0,500)});
}
const unicode=['Cedar','世界','',String.fromCodePoint(0x1f680)]
 .map(input=>({input,result:js.greet(input),expected:unsigned.greet(input)}));
const failures=observed.filter(x=>!x.nodeAgrees||!x.nativeAgrees);
const report={scope:'SIGNED_WIT_ABI_CROSS_HOST_DIFFERENTIAL',result:failures.length?'FAIL':'PASS',
  version:'cedar:math@0.2.0',cases:observed,unicode,firstFailure:failures[0]??null};
await writeFile(join(out,'signed-boundaries.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({scope:report.scope,result:report.result,
  cases:observed.length,firstFailure:report.firstFailure}));
assert.deepEqual(unicode.map(x=>x.result),unicode.map(x=>x.expected));
assert.equal(failures.length,0,'Signed WIT host semantic divergence');
