// Build-side adapter using the upstream real JS Component Model producer.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {componentize} from '@bytecodealliance/componentize-js';
const [source,wit,out]=process.argv.slice(2);
assert.ok(source&&wit&&out,'Usage: componentize.mjs SOURCE WIT OUTPUT');
const js=await readFile(source,'utf8'),interfaceText=await readFile(wit,'utf8');
assert.match(interfaceText,/package cedar:math@0\.1\.0/);
const produced=await componentize(js,interfaceText,{
  disableFeatures:['stdio','random','clocks','http','fetch-event']
});
assert.ok(produced.component instanceof Uint8Array || Buffer.isBuffer(produced.component));
const buf=Buffer.from(produced.component);
assert.equal(buf.subarray(0,8).toString('hex'),'0061736d0d000100');
await mkdir(dirname(resolve(out)),{recursive:true});
await writeFile(out,buf);
console.log(JSON.stringify({scope:'ORIGINAL_JS_TYPED_WIT_COMPONENT',bytes:buf.length,
  imports:produced.imports??[],compiler:'componentize-js',sourceProvenance:'original-fixed-fixture'}));
