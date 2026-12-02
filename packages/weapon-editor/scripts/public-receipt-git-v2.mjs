#!/usr/bin/env node
// Verify the public v2 receipt against actual Git objects and checked-out bytes.
// This is structural verification, never an authorization or release command.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sha256,canonicalEntries,portablePath,validatePublicManifest,verifyPublicTree} from './public-receipt-contract-v2.mjs';

const MANIFEST='promotion-manifest.json';
const FILE_LIMIT=4096, BYTE_LIMIT=32*1024*1024, TOTAL_LIMIT=256*1024*1024;
const check=(condition,message)=>{if(!condition)throw Error(message);};
const decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
function git(root,args,limit=BYTE_LIMIT+1024) {
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)));
  env.GIT_NO_REPLACE_OBJECTS='1';
  env.GIT_OPTIONAL_LOCKS='0';
  const r=spawnSync('git',['-c','core.fsmonitor=false','-C',root,...args],
    {env,encoding:null,maxBuffer:limit,timeout:30000,stdio:['ignore','pipe','pipe']});
  check(!r.error&&r.status===0,'Git object read failed: '+args[0]);
  return r.stdout;
}
function oid(s) {check(typeof s==='string'&&/^[0-9a-f]{40}$/.test(s),'Invalid Git object identity');return s;}
function records(root,commit) {
  const out=decode(git(root,['ls-tree','-r','-z','-l',oid(commit)],8*1024*1024));
  const rows=out.split('\0');
  check(rows.pop()==='', 'Incomplete Git tree record');
  check(rows.length<=FILE_LIMIT,'Public tree file budget');
  const records=rows.map(row=>{
    const i=row.indexOf('\t');
    check(i>0,'Invalid Git tree record');
    const m=/^(100644|100755) blob ([0-9a-f]{40}) +([0-9]+)$/.exec(row.slice(0,i));
    check(m,'Nonregular or invalid public tree entry');
    const size=Number(m[3]);
    check(Number.isSafeInteger(size)&&size<=BYTE_LIMIT,'Public blob byte budget');
    return {path:portablePath(row.slice(i+1)),gitMode:m[1],object:oid(m[2]),size};
  });
  check(records.reduce((n,r)=>n+r.size,0)<=TOTAL_LIMIT,'Public tree total byte budget');
  // Validate path/mode/collision properties before loading any blobs.
  canonicalEntries(records.map(({path,gitMode,size})=>({path,gitMode,size,sha256:'0'.repeat(64)})),{allowManifest:true});
  return records;
}
function blob(root,record) {
  const bytes=git(root,['cat-file','blob',record.object],record.size+1024);
  check(bytes.length===record.size,'Git blob length mismatch');
  return bytes;
}
function entry(record,bytes) {
  return {path:record.path,gitMode:record.gitMode,size:bytes.length,sha256:sha256(bytes)};
}
function verifyWorktree(root,record,bytes) {
  const full=path.join(root,...record.path.split('/'));
  const st=fs.lstatSync(full);
  check(st.isFile()&&!st.isSymbolicLink()&&fs.realpathSync(full)===full,'Unsafe or missing checked-out file: '+record.path);
  check(st.size===bytes.length&&fs.readFileSync(full).equals(bytes),'Checked-out bytes differ: '+record.path);
  if(process.platform!=='win32')
    check((st.mode&0o100?'100755':'100644')===record.gitMode,'Checked-out mode differs: '+record.path);
}
export function verifyCommittedPublicReceipt(repoRoot) {
  const root=fs.realpathSync(repoRoot);
  check(fs.realpathSync(decode(git(root,['rev-parse','--show-toplevel'])).trim())===root,'Expected public checkout root');
  const head=oid(decode(git(root,['rev-parse','HEAD'])).trim());
  const raw=decode(git(root,['cat-file','commit',head]));
  const split=raw.indexOf('\n\n');
  check(split>=0,'Malformed public commit object');
  const parents=raw.slice(0,split).split('\n').filter(x=>x.startsWith('parent ')).map(x=>oid(x.slice(7)));
  check(parents.length===1,'Public projection must have one parent');
  const now=records(root,head);
  const manifestRecord=now.find(r=>r.path===MANIFEST);
  check(manifestRecord&&manifestRecord.gitMode==='100644','Missing regular public manifest');
  const manifest=validatePublicManifest(JSON.parse(decode(blob(root,manifestRecord))));
  check(manifest.publicProjectionBaseSha===parents[0],'Public HEAD parent does not equal projection base');
  const previous=new Map(records(root,parents[0]).map(r=>[r.path,r]));
  const kept=manifest.releaseReceipt.retained.map(e=>{
    const r=previous.get(e.path);
    check(r,'Retained path absent from public parent: '+e.path);
    return entry(r,blob(root,r));
  });
  const entries=now.map(r=>{const bytes=blob(root,r);verifyWorktree(root,r,bytes);return entry(r,bytes);});
  check(!decode(git(root,['status','--porcelain=v1','--untracked-files=no'])).trim(),'Tracked public checkout is dirty');
  check(oid(decode(git(root,['rev-parse','HEAD'])).trim())===head,'Public HEAD changed during verification');
  return {...verifyPublicTree(manifest,{publicHeadSha:head,parentShas:parents,entries,retainedBaseEntries:kept}),
    kind:'oxce-mod-studio-public-release-receipt-verification',scope:'committed-public-tree-and-worktree'};
}
const script=fileURLToPath(import.meta.url);
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(script)) {
  try {
    const root=path.resolve(path.dirname(script),'..','..','..');
    const args=process.argv.slice(2);
    check(!args.length||(args.length===2&&args[0]==='--manifest'&&path.resolve(args[1])===path.join(root,MANIFEST)),
      'Only the tracked root promotion-manifest.json is accepted');
    process.stdout.write(JSON.stringify(verifyCommittedPublicReceipt(root),null,2)+'\n');
  } catch(e) {console.error('Public receipt verification refused: '+e.message);process.exitCode=2;}
}
