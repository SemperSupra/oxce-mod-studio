// SPDX-License-Identifier: GPL-3.0-or-later
// Adapt a pinned public host only in a disposable build directory.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const [mode,dir]=process.argv.slice(2);
assert.ok(dir);
const text=async name=>readFile(join(dir,name),'utf8');
if(mode==='source'){
  const name='app.mjs',src=await text(name);
  const eager='  gameFiles = await hydrate(build.files, contentBase);';
  const trigger='    const resources = await hydrate(engine.resources, engineBase);';
  assert.equal(src.split(eager).length,2);assert.equal(src.split(trigger).length,2);
  let patched=src.replace(eager,'').replace(trigger,'    if (!gameFiles) gameFiles = await hydrate(build.files, new URL(\'./\', localURL(release.gameBuild.url)));\n'+trigger);
  await writeFile(join(dir,name),patched);
  // Current host owns readiness presentation in runtime-host.mjs. A controlled
  // shell does not establish that either separately selected engine is cached.
  const runtime=await text('runtime-host.mjs'),ready="'Offline ready'";
  assert.equal(runtime.split(ready).length,2);
  await writeFile(join(dir,'runtime-host.mjs'),runtime.replace(ready,"'Launcher cached · prepare a game for offline use'"));
  await writeFile(join(dir,'sw.js'),await readFile(new URL('./shell-worker.js',import.meta.url)));
}else if(mode==='package'){
  const manifest=JSON.parse(await text('precache.json')),release=JSON.parse(await text('release.json'));
  const hash=v=>createHash('sha256').update(v).digest('hex');
  assert.equal(hash(JSON.stringify(manifest.files)),manifest.release);
  const files=new Map(manifest.files.map(e=>[e.url,e]));
  assert.equal(files.size,manifest.files.length);
  const source=JSON.parse(await text(release.sourceSnapshot.url)),build=JSON.parse(await text(release.gameBuild.url));
  const resolve=(parent,entry)=>new URL(entry.url,new URL(parent,'https://fixture.invalid/')).pathname.slice(1);
  const boot=new Set(['index.html','app.mjs','styles.css','icon.svg','manifest.webmanifest','runtime-host.mjs','release.json',
    ...release.workspaceAdapter.map(e=>e.url),release.sourceSnapshot.url,release.gameBuild.url,
    resolve(release.gameBuild.url,build.pipelineReceipt),...source.files.map(e=>resolve(release.sourceSnapshot.url,e))]);
  const stage=new Set(build.files.map(e=>resolve(release.gameBuild.url,e)));
  for(const name of boot)assert.ok(files.has(name),name);
  for(const name of stage)assert.ok(files.has(name),name);
  const deferredStage=[...stage].filter(name=>!boot.has(name));
  assert.ok(deferredStage.length>0);
  assert.ok([...boot].every(name=>!name.startsWith('engines/')));
  const worker=await text('sw.js');
  assert.ok(worker.includes(manifest.release));assert.equal(worker.split('__BOOT_MANIFEST__').length,2);
  await writeFile(join(dir,'sw.js'),worker.replace('__BOOT_MANIFEST__',JSON.stringify([...boot].sort())));
  const sum=names=>[...names].reduce((n,name)=>n+files.get(name).size,0);
  console.log(JSON.stringify({release:manifest.release,files:files.size,totalBytes:sum(files.keys()),bootFiles:boot.size,bootBytes:sum(boot),deferredStageFiles:deferredStage.length,deferredStageBytes:sum(deferredStage)},null,2));
}else throw Error('Expected source or package mode');

