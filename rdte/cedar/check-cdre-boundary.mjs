// Build/test-side qualification, not shipped with CDRE.
import assert from 'node:assert/strict';
import { readFile, readdir, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { SourceTextModule } from 'node:vm';
import { fileURLToPath } from 'node:url';

const [directory] = process.argv.slice(2);
assert.ok(directory, 'Usage: node --experimental-vm-modules check-cdre-boundary.mjs CABIN_DIRECTORY');
const root = resolve(directory), own = fileURLToPath(new URL('./',import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async name => JSON.parse(await readFile(join(root,name),'utf8'));
const expected = ['adapters/oxce.mjs','browser.mjs','core.mjs','emscripten-contract.mjs'];
async function files(dir, prefix='') {
  const result=[];
  for(const name of await readdir(dir)){
    const path=join(dir,name), info=await lstat(path), relative=prefix+name;
    assert.ok(!info.isSymbolicLink(),relative);
    if(info.isDirectory())result.push(...await files(path,relative+'/'));
    else {assert.ok(info.isFile(),relative);result.push(relative);}
  }
  return result.sort();
}
assert.deepEqual(await files(join(root,'cedar')),expected,'Unexpected CDRE payload');
const index=await json('precache.json');
assert.equal(sha(JSON.stringify(index.files)),index.release);
const inventory=new Map(index.files.map(f=>[f.url,f]));
assert.equal(inventory.size,index.files.length);
assert.deepEqual([...inventory.keys()].filter(p=>p.startsWith('cedar/')).sort(),expected.map(p=>'cedar/'+p));
const modules=new Map(), hashes=[], links=[];
for(const name of expected){
  const path='cedar/'+name, bytes=await readFile(join(root,path)), entry=inventory.get(path);
  assert.deepEqual(bytes,await readFile(join(own,name)),path+' differs from reviewed source');
  assert.equal(entry.size,bytes.length);assert.equal(entry.sha256,sha(bytes));
  const id='https://cdre.invalid/'+path;
  modules.set(id,new SourceTextModule(bytes.toString('utf8'),{identifier:id}));
  hashes.push({path,sha256:sha(bytes),bytes:bytes.length});
}
const visited=new Set();
function walk(id){
  if(visited.has(id))return;visited.add(id);
  const m=modules.get(id);assert.ok(m,id);
  const deps=m.dependencySpecifiers??m.moduleRequests.map(r=>r.specifier);
  for(const specifier of deps){
    assert.ok(specifier.startsWith('./')||specifier.startsWith('../'),specifier);
    const target=new URL(specifier,id).href;
    assert.ok(modules.has(target),'Dependency outside CDRE runtime closure: '+target);
    links.push({from:id,to:target});walk(target);
  }
}
const entry='https://cdre.invalid/cedar/browser.mjs';
walk(entry);
assert.deepEqual([...visited].sort(),[...modules.keys()].sort());
await modules.get(entry).link((specifier,referencingModule)=>{
  const dependency=modules.get(new URL(specifier,referencingModule.identifier).href);
  assert.ok(dependency,specifier);return dependency;
});
const policy=await json('cedar-policy.json');
const profiles=[];
for(const id of ['stock','modlab']){
  const ref=policy.catalogs[id], bytes=await readFile(join(root,ref.url));
  assert.equal(ref.sha256,sha(bytes));assert.equal(ref.size,bytes.length);
  const blueprint=JSON.parse(bytes);
  const artifactPaths=new Set(blueprint.artifacts.map(f=>f.url));
  assert.ok(expected.every(p=>artifactPaths.has('cedar/'+p)));
  assert.deepEqual([...artifactPaths].filter(p=>p.startsWith('cedar/')).sort(),expected.map(p=>'cedar/'+p));
  profiles.push(...blueprint.profiles.map(p=>p.id));
}
assert.deepEqual(profiles.sort(),['oxce.modlab.debug','oxce.modlab.validate','oxce.stock.play']);
console.log(JSON.stringify({scope:'ACTUAL_CABIN_CDRE_STATIC_MODULE_CLOSURE',release:index.release,
  moduleCount:hashes.length,sourceBytes:hashes.reduce((sum,f)=>sum+f.bytes,0),modules:hashes,
  links,profiles,buildSideModuleEmitted:false,staticLink:'PASS',dynamicAudit:'NOT_RUN'},null,2));
