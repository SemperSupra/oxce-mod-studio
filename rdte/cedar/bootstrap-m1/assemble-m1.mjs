// Cedar M1 producer: compose the exact qualified browser Cabin with one
// independently compiled Rust WASI Preview2 command. Same existing schema.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp,copyFile,mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {resolve as plan} from '../core.mjs';
const [browserRoot,wasiBinary,witFile,output]=process.argv.slice(2);
assert.ok(browserRoot&&wasiBinary&&witFile&&output,
 'Usage: assemble-m1.mjs B0_SITE RUST_WASIP2_COMPONENT WIT_TEXT OUTPUT_SITE');
const dest=resolve(output);
await cp(resolve(browserRoot),dest,{recursive:true,errorOnExist:true,force:false});
await mkdir(join(dest,'component'),{recursive:true});
await mkdir(join(dest,'interfaces'),{recursive:true});
await copyFile(wasiBinary,join(dest,'component/cedar-command.wasm'));
await copyFile(witFile,join(dest,'interfaces/wasi-command.wit'));
await copyFile(new URL('./LICENSE',import.meta.url),join(dest,'LICENSE'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=await readFile(join(dest,'component/cedar-command.wasm'));
assert.equal(bytes.subarray(0,8).toString('hex'),'0061736d0d000100',
 'Expected a WASI Preview2 Component Model binary');
const wit=await readFile(join(dest,'interfaces/wasi-command.wit'));
assert.match(wit.toString(),/wasi:cli/);
const old=JSON.parse(await readFile(join(dest,'blueprint.json'),'utf8'));
assert.equal(old.schema,1);
assert.deepEqual(old.profiles.map(x=>x.id),
 ['browser.desktop','browser.touch','browser.diagnostic']);
const additions=[
 {id:'artifact:wasi-command',url:'component/cedar-command.wasm',sha256:sha(bytes),size:bytes.length,mediaType:'application/wasm'},
 {id:'artifact:wasi-wit',url:'interfaces/wasi-command.wit',sha256:sha(wit),size:wit.length,mediaType:'text/plain'},
 {id:'artifact:source-license',url:'LICENSE',sha256:sha(await readFile(join(dest,'LICENSE'))),
  size:(await lstat(join(dest,'LICENSE'))).size,mediaType:'text/plain'}
];
const artifacts=[...old.artifacts,...additions];
const release='cedar:sha256:'+sha(JSON.stringify(artifacts));
const manifest={schema:1,release,artifacts,
 components:[...old.components,{
  id:'component:wasi-command',
  requires:[],artifacts:additions.map(x=>x.id)}],
 profiles:[...old.profiles,{
  id:'wasi.command',job:'cedar.wasi.run',
  requires:['wasi:p2','component-model','wasmtime:48'],
  roots:['component:wasi-command']}]};
const wasm=plan(manifest,{job:'cedar.wasi.run',profile:'wasi.command',
 host:['wasi:p2','component-model','wasmtime:48'],
 admittedProfiles:['wasi.command'],admittedRelease:release});
assert.deepEqual(wasm.artifacts.map(x=>x.id),additions.map(x=>x.id));
const browser=plan(manifest,{job:'cedar.bootstrap',profile:'browser.desktop',
 host:['browser','javascript-esm'],admittedProfiles:['browser.desktop'],admittedRelease:release});
assert.equal(browser.artifacts.length,1);
assert.throws(()=>plan(manifest,{job:'cedar.wasi.run',profile:'browser.desktop',
 host:['browser','javascript-esm'],admittedProfiles:['browser.desktop'],admittedRelease:release}),e=>e.code==='PROFILE');
assert.throws(()=>plan(manifest,{job:'cedar.bootstrap',profile:'wasi.command',
 host:['browser','javascript-esm'],admittedProfiles:['wasi.command'],admittedRelease:release}),e=>e.code==='PROFILE');
const rendered=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
const pin=sha(rendered);
await writeFile(join(dest,'blueprint.json'),rendered);
const entry=await readFile(join(dest,'entry.mjs'),'utf8');
const before="const pin='"+sha(await readFile(join(resolve(browserRoot),'blueprint.json')))+"';";
assert.equal(entry.split(before).length,2,'Browser entry pin changed without review');
await writeFile(join(dest,'entry.mjs'),entry.replace(before,"const pin='"+pin+"';"));
const oldProducer=JSON.parse(await readFile(join(dest,'producer.json')));
const receipt={scope:'CEDAR_M1_ONE_LOGICAL_MULTI_HOST_CABIN',release,pin,
 derivedFromBrowserPin:oldProducer.pin,profiles:manifest.profiles.map(x=>x.id),
 wasmSha256:additions[0].sha256,wasmBytes:additions[0].size,
 witSha256:additions[1].sha256,sourceLicenseSha256:additions[2].sha256,
 browserEntrypoint:'entry.mjs',wasiHostEntrypoint:'external trusted launch-wasi.mjs',
 crossPlatformSingleBinary:false,trustRoot:'SEPARATE_EXACT_PIN_NOT_TUF'};
await writeFile(join(dest,'producer.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt));
