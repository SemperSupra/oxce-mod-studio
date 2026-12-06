#!/usr/bin/env node
// Build-only postprocessor on the disposable, previously verified Cedar Cabin.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile,writeFile,mkdir,lstat,realpath } from 'node:fs/promises';
import { resolve,join,extname,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { digestWorkerTemplate } from './make-worker.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const TYPES=Object.freeze({
  '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.json':'application/json','.wasm':'application/wasm',
  '.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'
});
const type=path=>TYPES[extname(path).toLowerCase()]??'application/octet-stream';
function replaceOnce(source,before,after){
  assert.equal(source.split(before).length,2,before);return source.replace(before,after);
}
export async function install(directory,evidence){
  const root=await realpath(resolve(directory)),info=await lstat(root);
  assert.ok(info.isDirectory()&&!info.isSymbolicLink(),'Invalid Cabin root');
  const file=async name=>{
    const p=resolve(root,name);
    assert.ok(p.startsWith(root+sep));
    assert.equal(await realpath(p),p);
    const info=await lstat(p);assert.ok(info.isFile()&&!info.isSymbolicLink());
    return readFile(p);
  };
  const manifest=JSON.parse((await file('precache.json')).toString());
  assert.equal(manifest.format,'oxce-workshop/precache/v1');
  assert.equal(sha(JSON.stringify(manifest.files)),manifest.release);
  const old=manifest.release;
  const before=await file('sw.js'),script=before.toString();
  const match=script.match(/const BOOT=(\[[^\n]*\]);/);
  assert.ok(match,'Current boot closure missing');
  const boot=JSON.parse(match[1]);
  assert.ok(Array.isArray(boot)&&boot.length>0&&boot.every(p=>manifest.files.some(f=>f.url===p)));
  const source=await readFile(new URL('../../progressive-delivery/shell-worker.js',import.meta.url),'utf8');
  const original=replaceOnce(replaceOnce(source,'__RELEASE_ID__',old),'__BOOT_MANIFEST__',JSON.stringify(boot));
  assert.equal(script,original,'Current worker must be the exact original generated candidate');
  const rows=[];const seen=new Set(),digests=new Map();
  for(const entry of manifest.files){
    assert.ok(!seen.has(entry.url),'Duplicate path');seen.add(entry.url);
    const bytes=await file(entry.url);
    assert.equal(bytes.length,entry.size,entry.url);
    assert.equal(sha(bytes),entry.sha256,entry.url);
    assert.ok(!entry.url.startsWith('__objects__/'),'Reserved runtime object prefix');
    assert.ok(!Object.hasOwn(entry,'mediaType'),'Existing mediaType must be reconciled, not overwritten');
    const prev=digests.get(entry.sha256);
    assert.ok(prev===undefined||prev===entry.size,'Conflicting same-digest sizes');
    digests.set(entry.sha256,entry.size);
    rows.push({...entry,mediaType:type(entry.url)});
  }
  const next={...manifest,files:rows};
  next.release=sha(JSON.stringify(rows));
  const compiled=replaceOnce(replaceOnce(digestWorkerTemplate(source),'__RELEASE_ID__',next.release),'__BOOT_MANIFEST__',JSON.stringify(boot));
  assert.ok(compiled.includes('oxce-cdre-digest-r4-'));
  // sw.js is deliberately not in the index. No other product file is changed.
  await writeFile(join(root,'precache.json'),JSON.stringify(next,null,2)+'\n');
  await writeFile(join(root,'sw.js'),compiled);
  const report={scope:'CDRE_R4_LOCALHOST_DIGEST_WORKER',originalRelease:old,newRelease:next.release,
    paths:rows.length,uniqueDigests:digests.size,theoreticalAliasBytes:rows.reduce((n,f)=>n+f.size,0)-[...digests].reduce((n,[,size])=>n+size,0),
    bootFiles:boot.length,publisherMediaTypes:[...new Set(rows.map(f=>f.mediaType))].sort(),
    objectCache:'scope-and-release-digest-keyed',responseHeaders:'publisher mediaType + local no-store contract',
    networkSavings:'MEASURE_IN_REAL_BROWSER',productionUpdate:'NOT_IMPLEMENTED'};
  await mkdir(resolve(evidence),{recursive:true});
  await writeFile(join(resolve(evidence),'digest-worker-install.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.argv.length!==4)throw Error('Usage: install-digest.mjs QUALIFIED_CABIN EVIDENCE_DIR');
  install(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
}
