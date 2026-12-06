// Browser-independent semantic comparison for a real generated component.
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as ordinary from './operations.mjs';
const [root]=process.argv.slice(2);
assert.ok(root);
const component=await import(pathToFileURL(join(resolve(root),'web/math.js')).href);
const samples=[[0,0],[20,22],[4294967295,1],[0,4294967295],[4294967295,4294967295]];
for(const [a,b] of samples)assert.equal(component.add(a,b),ordinary.add(a,b));
for(const name of ['Cedar','世界','',String.fromCodePoint(0x1f680)])
 assert.equal(component.greet(name),ordinary.greet(name));
console.log(JSON.stringify({scope:'ORIGINAL_JS_VS_TYPED_WASM_NODE',result:'PASS',cases:samples.length+4,
  interface:'cedar:math@0.1.0'}));
