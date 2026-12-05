/* SPDX-License-Identifier: GPL-3.0-or-later
 * Exercise the real browser IndexedDB workspace adapter against the entire
 * original example project. No editor or engine doubles; the browser edit is
 * an adapter-level operation, not a VS Code inspector/UI qualification.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { verifyFiles, fileTreeHash, sha256, relativePath } from '../runtime-host.mjs';

const [projectRoot, sourceList, adapterDir, editorDir, out] = process.argv.slice(2).map(p=>resolve(p));
assert.ok(out, 'usage: edit-project-in-browser.mjs PROJECT SOURCE_LIST ADAPTER EDITOR OUT');
const require = createRequire(resolve(editorDir,'package.json'));
const { chromium } = require('playwright');
const source = [];
for (const path of JSON.parse(await readFile(sourceList,'utf8'))) {
  relativePath(path);
  const bytes = new Uint8Array(await readFile(resolve(projectRoot,path)));
  source.push({path,bytes,sha256:await sha256(bytes)});
}
const original = await verifyFiles(source);
const originalTree = await fileTreeHash(original);
const input = original.map(f=>({path:f.path,sha256:f.sha256,base64:Buffer.from(f.bytes).toString('base64')}));
const modules = new Map(await Promise.all(['index.mjs','indexeddb.mjs'].map(async name=>['/'+name,await readFile(resolve(adapterDir,name))])));
const server = createServer((req,res)=>{
  if(req.method!=='GET') {res.writeHead(405).end();return;}
  if(req.url==='/') {res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>OXCE working-copy integration test</title><p>Real repository adapter test</p>');return;}
  const bytes=modules.get(req.url);
  if(!bytes){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(bytes);
});
await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)});
let browser;
try {
  assert.ok(process.env.STUDIO_CHROMIUM,'Use the runner\'s actual Chromium binary');
  browser=await chromium.launch({executablePath:process.env.STUDIO_CHROMIUM,headless:true});
  const context=await browser.newContext();
  const url='http://127.0.0.1:'+server.address().port+'/';
  const page=await context.newPage();await page.goto(url);
  const editPath='user/mods/signal-frontier/Ruleset/10-core.rul';
  const browserReceipt=await page.evaluate(async ({input,editPath,originalTree})=>{
    const {openRepository}=await import('/index.mjs');
    const {openIndexedStore}=await import('/indexeddb.mjs');
    const store=await openIndexedStore('oxce-full-project-roundtrip');
    const workspace=await openRepository({store,projectId:'signal-frontier',
      repository:'https://github.com/SemperSupra/oxce-mod-studio',
      commit:'af3f9ec846c5745f756ae6041ba5977e4116411d',
      files:input.map(f=>({path:f.path,bytes:Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0))})),
      origin:'verified-public-reference-project'});
    const before=await workspace.snapshot();
    if(before.treeSha256!==originalTree || before.generation!==0 || before.dirty)throw new Error('Browser import identity mismatch');
    const target=before.files.find(f=>f.path===editPath);
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(target.bytes);
    if(raw.split('initialFunding: 2000').length!==2)throw new Error('Expected exactly one initial funding scalar');
    const changed=new TextEncoder().encode(raw.replace('initialFunding: 2000','initialFunding: 2300'));
    const result=await workspace.writeFile(editPath,changed,{expectedSha256:target.sha256});
    let rejected=false;try{await workspace.writeFile(editPath,target.bytes,{expectedSha256:target.sha256});}
    catch(e){rejected=e.code==='SOURCE_CONFLICT'}
    if(!rejected)throw new Error('Browser accepted a stale source write');
    const after=await workspace.snapshot();
    if(after.generation!==1 || !after.dirty || result.sha256===target.sha256)throw new Error('Browser edit identity mismatch');
    const changes=await workspace.changes();
    if(changes.length!==1 || changes[0].path!==editPath)throw new Error('Unexpected browser source change');
    store.close();
    return {before:before.treeSha256,after:after.treeSha256,editPath,generation:after.generation,
      staleWriteRejected:rejected,beforeHash:target.sha256,afterHash:result.sha256};
  },{input,editPath,originalTree});
  await page.close();
  const reopened=await context.newPage();await reopened.goto(url);
  const exported=await reopened.evaluate(async()=>{
    const {openStoredRepository}=await import('/index.mjs');
    const {openIndexedStore}=await import('/indexeddb.mjs');
    const store=await openIndexedStore('oxce-full-project-roundtrip');
    const ws=await openStoredRepository({store,projectId:'signal-frontier'});
    const snap=await ws.snapshot();
    const files=snap.files.map(f=>{
      let encoded='';
      for(let i=0;i<f.bytes.length;i+=0x6000) encoded+=String.fromCharCode(...f.bytes.subarray(i,i+0x6000));
      return {path:f.path,sha256:f.sha256,base64:btoa(encoded)};
    });
    store.close();return {...snap,files};
  });
  assert.equal(exported.generation,1);assert.equal(exported.dirty,true);assert.equal(exported.treeSha256,browserReceipt.after);
  const files=await verifyFiles(exported.files.map(f=>({path:f.path,sha256:f.sha256,bytes:new Uint8Array(Buffer.from(f.base64,'base64'))})));
  assert.equal(await fileTreeHash(files),exported.treeSha256);
  assert.deepEqual(files.map(f=>f.path),original.map(f=>f.path));
  assert.deepEqual(files.filter((f,i)=>f.sha256!==original[i].sha256).map(f=>f.path),[editPath]);
  const originalText=new TextDecoder().decode(original.find(f=>f.path===editPath).bytes);
  assert.equal(new TextDecoder().decode(files.find(f=>f.path===editPath).bytes),originalText.replace('initialFunding: 2000','initialFunding: 2300'));
  await mkdir(out);
  const root=resolve(out,'project');await mkdir(root);
  for(const f of files){const path=resolve(root,f.path);await mkdir(dirname(path),{recursive:true});await writeFile(path,f.bytes,{flag:'wx'});}
  const {files:ignored,...identity}=exported;
  await writeFile(resolve(out,'source-list.json'),JSON.stringify(files.map(f=>f.path))+'\n');
  await writeFile(resolve(out,'snapshot-identity.json'),JSON.stringify(identity,null,2)+'\n');
  await writeFile(resolve(out,'browser-receipt.json'),JSON.stringify({...browserReceipt,
    browser:browser.version(),files:files.length,reopened:true,gitOperations:'NOT_PROVIDED',
    scope:'ACTUAL_BROWSER_INDEXEDDB_FULL_PROJECT_EDIT'},null,2)+'\n');
  console.log(JSON.stringify(browserReceipt));
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
