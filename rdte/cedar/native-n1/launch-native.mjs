// Cedar N1 host-compatible native launcher. No second manifest schema/resolver.
// Native executables are NOT sandboxed here; OS policy is authoritative.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,chmod,rm,lstat,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {resolve as plan} from '../core.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function execute({site,pin,profile,mode='compute',grantEnv=false,withhold=[]}){
 assert.ok(site&&/^[a-f0-9]{64}$/.test(pin),'TRUSTED_NATIVE_BLUEPRINT_PIN_REQUIRED');
 assert.ok(['compute','env'].includes(mode),'Unlisted native action');
 const root=await realpath(resolve(site));
 assert.ok((await lstat(root)).isDirectory());
 const raw=await readFile(join(root,'blueprint.json'));
 assert.equal(sha(raw),pin,'CABIN_BLUEPRINT_PIN_MISMATCH');
 const bp=JSON.parse(raw.toString('utf8'));
 const system=process.platform,arch=process.arch==='x64'?'amd64':process.arch;
 let host=['native','os:'+system,'arch:'+arch].filter(x=>!withhold.includes(x));
 const admitted=['native.linux.amd64','native.win32.amd64','native.darwin.amd64','native.darwin.arm64'];
 const requested=profile??'native.'+system+'.'+arch;
 const p=plan(bp,{job:'cedar.native.run',profile:requested,
  host,admittedProfiles:admitted,admittedRelease:bp.release});
 assert.equal(p.artifacts.length,2);
 const binary=p.artifacts.find(x=>x.id==='artifact:'+requested);
 assert.ok(binary,'Missing selected native executable in profile');
 const artifacts=new Map();
 for(const art of p.artifacts){
  const filename=resolve(root,art.url),rel=relative(root,filename);
  assert.ok(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));
  assert.equal(await realpath(filename),filename,'Unadmitted symlink');
  const st=await lstat(filename);assert.ok(st.isFile()&&!st.isSymbolicLink());
  const bytes=await readFile(filename);
  assert.equal(bytes.length,art.size,'Native object size mismatch');
  assert.equal(sha(bytes),art.sha256,'Native object hash mismatch');
  artifacts.set(art.id,{bytes,mode:st.mode});
 }
 const original=artifacts.get(binary.id);
 let stage,output;
 try{
  stage=await mkdtemp(join(tmpdir(),'cedar-native-n1-'));
  const name=system==='win32'?'run.exe':'run';
  const runnable=join(stage,name);
  await writeFile(runnable,original.bytes,{flag:'wx',mode:0o700});
  if(system!=='win32')await chmod(runnable,0o700);
  assert.equal(sha(await readFile(runnable)),binary.sha256);
  const started=process.hrtime.bigint();
  const result=spawnSync(runnable,[mode],{cwd:stage,encoding:'utf8',timeout:15000,
   windowsHide:true,env:grantEnv?{CEDAR_NATIVE_TEST:'admitted'}:{}});
  output={status:result.status,signal:result.signal,stdout:result.stdout??'',
   stderr:result.stderr??'',durationMs:Number(process.hrtime.bigint()-started)/1e6,
   error:result.error?String(result.error):null};
 }finally{if(stage)await rm(stage,{recursive:true,force:true});}
 return {scope:'ACTUAL_CEDAR_NATIVE_HOST_PROFILE',profile:requested,release:bp.release,
  pin,artifactSha256:binary.sha256,host,goos:system==='win32'?'windows':system,
  arch,mode,grantEnv,sourceExecutable:!!(original.mode&0o111),
  stagingRemoved:true,...output};
}
