// Cedar build/deployment side: select a stock-only OXCE Cabin closure from
// the existing admitted product Blueprint. Not a new product schema.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from '../cedar/core.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const job='oxce.play',profile='oxce.stock.play';
export async function selectStock(distribution){
  const read=async name=>distribution.read(name);
  const policy=JSON.parse((await read('cedar-policy.json')).toString('utf8'));
  assert.equal(policy.format,'cedar-oxce/rdte-v1');
  assert.equal(policy.scope,'rdte');
  assert.ok(policy.admittedProfiles.includes(profile));
  const reference=policy.catalogs.stock;
  assert.equal(reference.url,'cedar-stock.json');
  const bytes=await read(reference.url);
  assert.equal(bytes.length,reference.size);
  assert.equal(sha(bytes),reference.sha256);
  const bp=JSON.parse(bytes.toString('utf8'));
  const plan=resolve(bp,{job,profile,host:['browser','wasm','oxce.es-factory.prepared-files.v1'],
    admittedRelease:policy.release,admittedProfiles:policy.admittedProfiles});
  assert.equal(plan.profile,profile);
  const allowed=new Set(plan.artifacts.map(row=>row.url));
  for(const name of ['precache.json','sw.js','cedar-policy.json','cedar-stock.json','release.json'])allowed.add(name);
  // Preserve the exact service-worker boot closure even when not a runtime job
  // artifact, along with stock corresponding-source/license obligations.
  const worker=(await read('sw.js')).toString('utf8');
  const match=worker.match(/const BOOT=(\[[^\n]*\]);/);
  assert.ok(match,'Pinned worker boot closure missing');
  const boot=JSON.parse(match[1]);
  assert.ok(Array.isArray(boot)&&boot.length>0);
  for(const name of boot)allowed.add(name);
  const all=distribution.plan.artifacts,byPath=new Map(all.map(f=>[f.url,f]));
  const archiveRoot='engines/stock/corresponding-source.tar.gz';
  const archiveManifest=archiveRoot+'.download.json';
  const archiveParts=all.filter(f=>f.url.startsWith(archiveRoot+'.parts/'));
  assert.ok(byPath.has(archiveManifest)&&archiveParts.length>=2,'Missing stock corresponding-source multipart archive');
  allowed.add(archiveManifest);
  for(const part of archiveParts)allowed.add(part.url);
  for(const f of all){
    if(f.url==='LICENSE'||f.url.startsWith('licenses/')||
       (f.url.startsWith('engines/stock/')&&
       (f.url.includes('/licenses/')||f.url.endsWith('/corresponding-source.tar.gz'))))
      allowed.add(f.url);
  }
  for(const name of allowed)assert.ok(byPath.has(name),'Required artifact not in pinned distribution: '+name);
  assert.ok(![...allowed].some(p=>p.startsWith('engines/modlab/')||p==='cedar-modlab.json'),
    'Stock profile included a diagnostic engine or its catalog');
  const selected=all.filter(f=>allowed.has(f.url)),excluded=all.filter(f=>!allowed.has(f.url));
  const bytesCount=rows=>rows.reduce((n,f)=>n+f.size,0);
  const digests=new Map();
  for(const row of selected)digests.set(row.sha256,row.size);
  const report={scope:'CEDAR_SELECTED_STOCK_OXCE_PROFILE',release:distribution.plan.release,
    productRelease:policy.release,profile,job,bootFiles:boot.length,
    fullPaths:all.length,fullLogicalBytes:bytesCount(all),
    selectedPaths:selected.length,selectedLogicalBytes:bytesCount(selected),
    selectedDigestObjects:digests.size,selectedUniqueBytes:[...digests.values()].reduce((a,b)=>a+b,0),
    excludedPaths:excluded.length,excludedLogicalBytes:bytesCount(excluded),
    includesStockCorrespondingSource:allowed.has(archiveManifest)&&archiveParts.every(f=>allowed.has(f.url)),
    stockSourceParts:archiveParts.length,stockSourcePartBytes:archiveParts.reduce((n,f)=>n+f.size,0),
    excludesModLab:true,fullSiteReconstructed:false};
  assert.ok(report.selectedLogicalBytes<report.fullLogicalBytes,'No selective materialization benefit');
  return {allowed,plan,report};
}
