#!/usr/bin/env node
// Bounded Cedar build/distribution selective acquisition; not resident in CDRE.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,rename,rm,lstat} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openDistribution,toBlueprint,sha} from './store.mjs';
import {selectStock} from './select-stock.mjs';
const absent=async p=>{try{await lstat(p);return false}catch(e){if(e.code==='ENOENT')return true;throw e;}};
export async function acquireStock(blueprint,pin,source,destination){
  const dest=resolve(destination),parent=dirname(dest);
  assert.ok(await absent(dest),'Selected destination already exists');
  const st=await lstat(parent);assert.ok(st.isDirectory()&&!st.isSymbolicLink(),'Invalid destination parent');
  const dist=await openDistribution(blueprint,pin,source);
  const selection=await selectStock(dist);
  assert.equal(selection.report.includesStockCorrespondingSource,true);
  assert.equal(selection.report.excludesModLab,true);
  const paths=dist.plan.artifacts.filter(f=>selection.allowed.has(f.url));
  assert.equal(paths.length,selection.report.selectedPaths);
  assert.ok(!paths.some(f=>f.url.startsWith('engines/modlab/')||f.url==='cedar-modlab.json'));
  // Reuse existing canonical full-distribution schema, never an alternate manual manifest.
  const bp=toBlueprint(paths.map(f=>({path:f.url,size:f.size,sha256:f.sha256})));
  const bytes=Buffer.from(JSON.stringify(bp,null,2)+'\n');
  const selectedPin=sha(bytes),seen=new Set(),temp=await mkdtemp(join(parent,'.cedar-c6-'));
  let acquiredBytes=0,objects=0;
  try{
    await mkdir(join(temp,'store','objects'),{recursive:true});
    for(const f of paths){
      if(seen.has(f.sha256))continue;
      const content=await dist.read(f.url); // validates bounded size, SHA-256, HTTP redirect and errors
      assert.equal(content.length,f.size);assert.equal(sha(content),f.sha256);
      await writeFile(join(temp,'store','objects',f.sha256),content,{flag:'wx'});
      seen.add(f.sha256);acquiredBytes+=content.length;objects++;
    }
    await writeFile(join(temp,'blueprint.json'),bytes,{flag:'wx'});
    const check=await openDistribution(join(temp,'blueprint.json'),selectedPin,join(temp,'store'));
    assert.equal(check.plan.artifacts.length,paths.length);
    for(const f of check.plan.artifacts){
      const content=await check.read(f.url);assert.equal(sha(content),f.sha256);
    }
    assert.ok(await absent(dest),'Selected destination appeared during staging');
    await rename(temp,dest);
    return {scope:'ACTUAL_STOCK_SELECTIVE_OBJECT_ACQUISITION',source:dist.mode,
      fullBlueprintSha256:pin,selectedBlueprintSha256:selectedPin,
      fullPaths:selection.report.fullPaths,fullLogicalBytes:selection.report.fullLogicalBytes,
      selectedPaths:paths.length,selectedLogicalBytes:selection.report.selectedLogicalBytes,
      selectedUniqueBytes:acquiredBytes,selectedObjects:objects,
      excludedLogicalBytes:selection.report.excludedLogicalBytes,
      stockSourceParts:selection.report.stockSourceParts,
      stockSourcePartBytes:selection.report.stockSourcePartBytes,
      includesStockCorrespondingSource:true,excludesModLab:true,
      profile:'oxce.stock.play',originalRelease:dist.plan.release,selectedRelease:bp.release,
      responseBytes:'MEASURE_AT_ORIGIN',reconstructedSite:false,
      authenticatedReleaseDiscovery:'NOT_QUALIFIED'};
  }finally{await rm(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [blueprint,pin,source,dest,reportPath]=process.argv.slice(2);
  if(!blueprint||!pin||!source||!dest||!reportPath)throw Error('Usage: acquire-stock.mjs BLUEPRINT TRUSTED_PIN HTTP_SOURCE DESTINATION REPORT');
  acquireStock(blueprint,pin,source,dest).then(async r=>{
    await writeFile(reportPath,JSON.stringify(r,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(r));
  }).catch(e=>{console.error(e);process.exitCode=1;});
}
