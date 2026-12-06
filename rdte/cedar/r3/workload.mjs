// Derive the tested workload from exact, actual Cedar consumer profiles.
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { resolve } from '../core.mjs';
const hash = b => createHash('sha256').update(b).digest('hex');
const [root,output] = process.argv.slice(2);
const source = readFileSync(new URL('../core.mjs',import.meta.url));
const json = p => JSON.parse(readFileSync(join(root,p)));
const index = json('precache.json');
assert.equal(hash(JSON.stringify(index.files)),index.release);
assert.equal(hash(readFileSync(join(root,'cedar/core.mjs'))),hash(source));
const inventory = new Map(index.files.map(f=>[f.url,f]));
const policy = json('cedar-policy.json');
assert.equal(policy.scope,'rdte');
const plans=[], union=new Map();
for (const [mode,engine] of [['play','stock'],['debug','modlab'],['validate','modlab']]) {
  const cat=policy.catalogs[engine];
  const bytes=readFileSync(join(root,cat.url));
  assert.equal(bytes.length,cat.size);assert.equal(hash(bytes),cat.sha256);
  const manifest=JSON.parse(bytes);
  const plan=resolve(manifest,{job:'oxce.'+mode,profile:'oxce.'+engine+'.'+mode,
    host:['browser','wasm','oxce.es-factory.prepared-files.v1'],
    admittedRelease:policy.release,admittedProfiles:policy.admittedProfiles});
  assert.equal(plan.profile,'oxce.'+engine+'.'+mode);
  for(const entry of plan.artifacts){
    const f=inventory.get(entry.url);assert.ok(f,entry.url);
    assert.equal(f.sha256,entry.sha256);assert.equal(f.size,entry.size);
    union.set(f.url,{url:f.url,size:f.size,sha256:f.sha256});
  }
  plans.push({profile:plan.profile,artifacts:plan.artifacts.length,uniqueBytes:plan.uniqueBytes,materializedBytes:plan.materializedBytes});
}
// This is an explicit union of three admitted payload closures. No full-site,
// boot-traffic or corresponding-source archive claim.
writeFileSync(output,JSON.stringify({release:index.release,plans,files:[...union.values()].sort((a,b)=>a.url<b.url?-1:a.url>b.url?1:0)},null,2)+'\n');
