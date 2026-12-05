/* SPDX-License-Identifier: GPL-3.0-or-later */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { sha256, verifyFiles, fileTreeHash } from '../runtime-host.mjs';
const [baseline,edited,browserEvidence,report]=process.argv.slice(2);
const path='user/mods/signal-frontier/Ruleset/10-core.rul';
async function load(root){
  const read=async n=>JSON.parse(await readFile(resolve(root,n),'utf8'));
  const source=await read('source-snapshot.json'),build=await read('game-build.json');
  const hydrate=async entries=>verifyFiles(await Promise.all(entries.map(async e=>{
    assert.equal(e.url,'objects/'+e.sha256);
    return {...e,bytes:new Uint8Array(await readFile(resolve(root,e.url)))};
  })));
  const files=await hydrate(source.files),staged=await hydrate(build.files);
  assert.equal(await fileTreeHash(files),source.treeSha256);
  assert.equal(await fileTreeHash(staged),build.contentTreeSha256);
  assert.deepEqual(build.source,{repository:source.repository,commit:source.commit,generation:source.generation,treeSha256:source.treeSha256});
  assert.equal(build.pipeline.exitCode,3);assert.equal(build.pipeline.missionSourceGate,'BLOCKED');
  // A receipt is a content-addressed object, not an engine-mountable path.
  const entry=build.pipelineReceipt;
  assert.equal(entry.url,'objects/'+entry.sha256);
  const bytes=new Uint8Array(await readFile(resolve(root,entry.url)));
  assert.equal(bytes.length,entry.size);
  assert.equal(await sha256(bytes),entry.sha256);
  assert.equal(entry.sha256,build.pipeline.receiptSha256);
  const receipt=JSON.parse(new TextDecoder().decode(bytes));
  assert.equal(receipt.sourceArchiveSHA256,build.archive.sha256);
  assert.equal(receipt.sourceArchiveBytes,build.archive.size);
  assert.equal(receipt.missionSourceGate,'BLOCKED');
  return {source,build,files,staged};
}
const a=await load(baseline),b=await load(edited);
const browser=JSON.parse(await readFile(browserEvidence,'utf8'));
assert.equal(a.source.treeSha256,browser.before);assert.equal(b.source.treeSha256,browser.after);
assert.equal(b.source.generation,1);assert.equal(b.source.dirty,true);
assert.equal(b.source.commit,a.source.commit);
assert.notEqual(b.build.archive.sha256,a.build.archive.sha256);
const compare=(before,after)=>{
  assert.deepEqual(before.map(x=>x.path),after.map(x=>x.path));
  const delta=before.filter((f,i)=>f.sha256!==after[i].sha256).map(f=>f.path);
  assert.deepEqual(delta,[path],'Unexpected changed file(s)');
  const text=new TextDecoder().decode(before.find(f=>f.path===path).bytes);
  assert.equal(new TextDecoder().decode(after.find(f=>f.path===path).bytes),text.replace('initialFunding: 2000','initialFunding: 2300'));
  return delta;
};
const sourceDelta=compare(a.files,b.files), stagedDelta=compare(a.staged,b.staged);
const display='user/mods/signal-frontier/Ruleset/11-display.rul';
assert.notEqual(a.files.find(f=>f.path===display).sha256,a.staged.find(f=>f.path===display).sha256);
assert.equal(a.staged.find(f=>f.path===display).sha256,b.staged.find(f=>f.path===display).sha256);
const result={sourceDelta,stagedDelta,browserEditGeneration:b.source.generation,
  originalArchive:a.build.archive.sha256,editedArchive:b.build.archive.sha256,
  generatedDisplayPreserved:true,sourceGate:'BLOCKED',nativeGameplay:'PENDING'};
await writeFile(report,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
