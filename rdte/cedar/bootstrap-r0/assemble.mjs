// Build an actual disposable Cabin with finite profiles, exact shim bytes and publisher pin.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {resolve as coreResolve} from '../core.mjs';
const target=process.argv[2];if(!target)throw Error('Usage: assemble.mjs OUTPUT_DIR');
const dst=resolve(target);
await mkdir(join(dst,'shims'),{recursive:true});
for(const name of ['core.mjs','bootstrap.mjs','shims/desktop.mjs','shims/touch.mjs','shims/diagnostic.mjs']){
 const file=name==='core.mjs'?new URL('../core.mjs',import.meta.url):new URL('./'+name,import.meta.url);
 await copyFile(file,join(dst,name));
}
const sha=b=>createHash('sha256').update(b).digest('hex');
const shims=[
 {id:'desktop',profile:'browser.desktop',job:'cedar.bootstrap',
  requires:['browser','javascript-esm'],path:'shims/desktop.mjs'},
 {id:'touch',profile:'browser.touch',job:'cedar.bootstrap',
  requires:['browser','javascript-esm','touch'],path:'shims/touch.mjs'},
 {id:'diagnostic',profile:'browser.diagnostic',job:'cedar.diagnose',
  requires:['browser','javascript-esm'],path:'shims/diagnostic.mjs'}
];
const artifacts=[];
for(const shim of shims){
 const b=await readFile(join(dst,shim.path));
 assert.ok(!/\bimport\s*(?:[('"]|{|\*)/.test(b.toString('utf8')),'Leaf shim must not have imports');
 artifacts.push({id:'artifact:'+shim.id,url:shim.path,sha256:sha(b),
  size:b.length,mediaType:'text/javascript'});
}
const release='cedar:sha256:'+sha(JSON.stringify(artifacts));
const manifest={schema:1,release,artifacts,
 components:shims.map(x=>({id:'component:'+x.id,requires:[],artifacts:['artifact:'+x.id]})),
 profiles:shims.map(x=>({id:x.profile,job:x.job,requires:x.requires,roots:['component:'+x.id]}))};
assert.equal(coreResolve(manifest,{job:'cedar.bootstrap',host:['browser','javascript-esm'],
 admittedRelease:release,admittedProfiles:['browser.desktop','browser.touch']}).profile,'browser.desktop');
const bytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n'),pin=sha(bytes);
await writeFile(join(dst,'blueprint.json'),bytes);
const index=[
 '<!doctype html><html lang="en"><head><meta charset="utf-8"/>',
 '<meta name="viewport" content="width=device-width,initial-scale=1"/>',
 '<title>Cedar cross-browser shim bootstrap R0</title></head>',
 '<body><main><h1>Cedar bootstrap experiment</h1>',
 '<p id="result" role="status">Starting</p></main>',
 '<script type="module" src="./entry.mjs"></script></body></html>'
].join('\n');
await writeFile(join(dst,'index.html'),index);
const entry=[
 "import {bootstrap} from './bootstrap.mjs';",
 "const pin='"+pin+"';",
 "window.__CEDAR_TEST__={pin,bootstrap};",
 "const touch=navigator.maxTouchPoints>0||matchMedia('(pointer: coarse)').matches;",
 "try {",
 " const selected=await bootstrap({pin,profile:touch?'browser.touch':'browser.desktop'});",
 " window.__CEDAR_RUNNING__=selected;",
 " document.querySelector('#result').textContent='active:'+selected.profile;",
 "} catch(error) { document.querySelector('#result').textContent='failed:'+String(error); }"
].join('\n');
await writeFile(join(dst,'entry.mjs'),entry+'\n');
const receipt={scope:'CEDAR_BROWSER_TARGET_BOOTSTRAP_PRODUCER_R0',release,pin,
 shimIdentities:artifacts,profiles:manifest.profiles.map(x=>x.id),
 bootstrapVersion:'browser-only-target-ESM',nativeAndWasiEntrypoints:'NOT_IMPLEMENTED'};
await writeFile(join(dst,'producer.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt));
