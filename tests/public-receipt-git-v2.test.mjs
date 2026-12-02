import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {sha256,manifestBytes,makePublicManifest,finalizePublicManifest,canonicalEntries} from '../packages/weapon-editor/scripts/public-receipt-contract-v2.mjs';
import {verifyCommittedPublicReceipt} from '../packages/weapon-editor/scripts/public-receipt-git-v2.mjs';

function git(root,...args) {
  const r=spawnSync('git',['-C',root,...args],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);return r.stdout.trim();
}
function fixture(fn) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'public-receipt-smoke-'));
  const write=(name,bytes)=>{const p=path.join(root,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,bytes);};
  const item=(name,bytes,gitMode='100644')=>({path:name,gitMode,size:Buffer.byteLength(bytes),sha256:sha256(bytes)});
  try {
    git(root,'init');git(root,'config','user.name','Synthetic Test');git(root,'config','user.email','synthetic@example.invalid');
    git(root,'config','core.autocrlf','false');git(root,'config','core.filemode','true');
    write('README.md','base\n');git(root,'add','-A');git(root,'commit','-m','synthetic base');
    const parent=git(root,'rev-parse','HEAD');
    const managed=[item('src/editor.mjs','export const v=1;\n')],retained=[item('README.md','base\n')];
    write('src/editor.mjs','export const v=1;\n');
    const draft=makePublicManifest({publicProjectionBaseSha:parent,managed});
    const manifest=finalizePublicManifest(draft,retained);
    write('promotion-manifest.json',manifestBytes(manifest));git(root,'add','-A');git(root,'commit','-m','synthetic projection');
    fn({root,parent,write,item,manifest,managed,retained});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('real Git exact direct child and retained base',()=>fixture(({root,parent})=>{
  const r=verifyCommittedPublicReceipt(root);assert.equal(r.status,'pass');assert.equal(r.publicProjectionBaseSha,parent);assert.equal(r.authorizationAssurance.cryptographicallySigned,false);
}));
test('reject uncommitted tracked drift even with assume-unchanged',()=>fixture(({root,write})=>{
  git(root,'update-index','--assume-unchanged','src/editor.mjs');write('src/editor.mjs','export const v=2;\n');
  assert.throws(()=>verifyCommittedPublicReceipt(root),/Checked-out bytes differ/);
}));
test('reject amended mode-only change',()=>fixture(({root})=>{
  git(root,'update-index','--chmod=+x','src/editor.mjs');if(process.platform!=='win32')fs.chmodSync(path.join(root,'src/editor.mjs'),0o755);
  git(root,'commit','--amend','--no-edit');assert.throws(()=>verifyCommittedPublicReceipt(root),/mode|content/i);
}));
test('reject unrelated subsequent commit',()=>fixture(({root})=>{
  git(root,'commit','--allow-empty','-m','extra');assert.throws(()=>verifyCommittedPublicReceipt(root),/parent/);
}));
test('reject forged retained bytes despite recomputed receipt',()=>fixture(({root,write,item,parent,managed})=>{
  write('README.md','changed\n');const m=finalizePublicManifest(makePublicManifest({publicProjectionBaseSha:parent,managed}),[item('README.md','changed\n')]);
  write('promotion-manifest.json',manifestBytes(m));git(root,'add','-A');git(root,'commit','--amend','--no-edit');
  assert.throws(()=>verifyCommittedPublicReceipt(root),/actual public parent tree/);
}));
test('reject unknown nested field and v1 document',()=>fixture(({root,write,manifest})=>{
  manifest.releaseReceipt.authorizationAssurance.extra='not allowed';
  write('promotion-manifest.json',manifestBytes(manifest));git(root,'add','-A');git(root,'commit','--amend','--no-edit');
  assert.throws(()=>verifyCommittedPublicReceipt(root),/payload mismatch/);
  manifest.schema=1;write('promotion-manifest.json',manifestBytes(manifest));git(root,'add','-A');git(root,'commit','--amend','--no-edit');
  assert.throws(()=>verifyCommittedPublicReceipt(root),/manifest identity/);
}));
test('reject extra tracked entry',()=>fixture(({root,write})=>{
  write('extra.txt','extra\n');git(root,'add','-A');git(root,'commit','--amend','--no-edit');assert.throws(()=>verifyCommittedPublicReceipt(root),/path set mismatch/);
}));
test('reject ambiguous directories and reserved manifest descendant',()=>{
  const e=path=>({path,gitMode:'100644',size:1,sha256:sha256('x')});
  for(const rows of [[e('A/x'),e('a/y')],[e('é/x'),e('e\u0301/y')],[e('promotion-manifest.json/x')]])
    assert.throws(()=>canonicalEntries(rows));
});
