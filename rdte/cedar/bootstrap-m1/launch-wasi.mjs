// Cedar M1 host-compatible bootstrap for one admitted WASI Preview2 component.
// The Node host launcher is NOT a WASI self-executing binary, or a CDRE resident module.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {resolve as choose} from '../core.mjs';
export const sha=b=>createHash('sha256').update(b).digest('hex');
function run(bin,args,opts={}){
 const x=spawnSync(bin,args,{encoding:'utf8',timeout:30000,windowsHide:true,
  ...opts});
 if(x.error)throw x.error;
 return {code:x.status,signal:x.signal,stdout:x.stdout??'',stderr:x.stderr??''};
}
export async function execute({site,pin,profile='wasi.command',mode='compute',
 cwd,allowDir=false,allowEnv=false,withhold=[]}){
 assert.ok(site&&/^[a-f0-9]{64}$/.test(pin),'TRUSTED_PIN_REQUIRED');
 assert.ok(['compute','read','env'].includes(mode),'Unlisted WASI operation');
 const base=await realpath(resolve(site));
 assert.ok((await lstat(base)).isDirectory());
 const bpRaw=await readFile(join(base,'blueprint.json'));
 assert.equal(sha(bpRaw),pin,'CABIN_BLUEPRINT_PIN_MISMATCH');
 const bp=JSON.parse(bpRaw.toString('utf8'));
 const version=run('wasmtime',['--version']);
 assert.equal(version.code,0,'No authorized compatible Wasmtime host');
 assert.match(version.stdout,/^wasmtime 48\./,'Only qualified Wasmtime48 admitted');
 let host=['wasi:p2','component-model','wasmtime:48'];
 host=host.filter(x=>!withhold.includes(x)); // TEST ONLY can remove observed capabilities.
 const selected=choose(bp,{job:'cedar.wasi.run',profile,host,
  admittedProfiles:['wasi.command'],admittedRelease:bp.release});
 assert.equal(selected.profile,'wasi.command');
 assert.deepEqual(selected.artifacts.map(f=>f.id),
  ['artifact:wasi-command','artifact:wasi-wit','artifact:source-license'],
  'WASI profile must bind exact binary/WIT/license artifacts');
 const content=new Map();
 for(const art of selected.artifacts){
  const file=resolve(base,art.url),rel=relative(base,file);
  assert.ok(!isAbsolute(rel)&&rel&&!rel.startsWith('..'+sep)&&rel!=='..',
   'Object path escaped admitted Cabin');
  const actual=await realpath(file);
  assert.equal(actual,file,'Unadmitted symlink');
  const st=await lstat(file);
  assert.ok(st.isFile()&&!st.isSymbolicLink());
  const bytes=await readFile(file);
  assert.equal(bytes.length,art.size,'WASI_ARTIFACT_SIZE_MISMATCH');
  assert.equal(sha(bytes),art.sha256,'WASI_ARTIFACT_DIGEST_MISMATCH');
  content.set(art.id,{file,bytes});
 }
 const component=content.get('artifact:wasi-command'),wit=content.get('artifact:wasi-wit');
 assert.equal(component.bytes.subarray(0,8).toString('hex'),'0061736d0d000100');
 assert.match(wit.bytes.toString(),/wasi:cli/);
 const validated=run('wasm-tools',['validate',component.file]);
 assert.equal(validated.code,0,'Component structurally rejected: '+validated.stderr);
 const produced=run('wasm-tools',['component','wit',component.file]);
 assert.equal(produced.code,0);
 assert.equal(sha(Buffer.from(produced.stdout)),sha(wit.bytes),
  'WIT_EVIDENCE_DOES_NOT_MATCH_COMPONENT');
 const args=['run'];
 let workingDirectory;
 if(cwd){
  workingDirectory=await realpath(resolve(cwd));
  assert.ok((await lstat(workingDirectory)).isDirectory());
 }
 if(allowDir){
  assert.ok(workingDirectory,'Preopen requires explicit existing host directory');
  args.push('--dir','.');
 }
 if(allowEnv)args.push('--env','CEDAR_WASI_TEST=admitted');
 args.push(component.file,mode);
 const result=run('wasmtime',args,{cwd:workingDirectory,env:{
  PATH:process.env.PATH??'',HOME:process.env.HOME??''}});
 return {scope:'ACTUAL_WASIP2_CEDAR_HOST_BOOT',release:bp.release,
  profile:selected.profile,componentSha256:sha(component.bytes),
  pin,host,mode,grants:{filesystem:allowDir,env:allowEnv},
  wasmHostVersion:version.stdout.trim(),...result};
}
