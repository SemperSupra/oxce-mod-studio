// Build-side adapter: use existing Go toolchain, Cedar core and exact CAS.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {resolve as plan} from '../core.mjs';
const [dstArg]=process.argv.slice(2);
assert.ok(dstArg,'Usage: producer.mjs DISTRIBUTION_DIRECTORY');
const dst=resolve(dstArg),sha=b=>createHash('sha256').update(b).digest('hex');
const targets=[
 {name:'native.linux.amd64',goos:'linux',arch:'amd64',host:'linux',file:'cedar-linux-amd64'},
 {name:'native.win32.amd64',goos:'windows',arch:'amd64',host:'win32',file:'cedar-windows-amd64.exe'},
 {name:'native.darwin.amd64',goos:'darwin',arch:'amd64',host:'darwin',file:'cedar-darwin-amd64'},
 {name:'native.darwin.arm64',goos:'darwin',arch:'arm64',host:'darwin',file:'cedar-darwin-arm64'}
];
await mkdir(join(dst,'native'),{recursive:true});
const licenseRaw=await readFile(new URL('./LICENSE',import.meta.url));
const licenseNormalized=Buffer.from(licenseRaw.toString('utf8').replace(/\r\n/g,'\n'));
await writeFile(join(dst,'LICENSE'),licenseNormalized);
const source=new URL('./probe.go',import.meta.url);
const version=spawnSync('go',['version'],{encoding:'utf8'});
assert.equal(version.status,0,version.stderr);
const sourceRaw=await readFile(source);
const sourceNormalized=Buffer.from(sourceRaw.toString('utf8').replace(/\r\n/g,'\n'));
const toolchain=/go version (go[0-9.]+) /.exec(version.stdout);
assert.ok(toolchain,'Go toolchain version is not in approved format');
const hostProvenance={scope:'CEDAR_NATIVE_HOST_BUILD_PROVENANCE',
 fullGoVersion:version.stdout.trim(),rawSourceSha256:sha(sourceRaw),
 sourceLFNormalizedSha256:sha(sourceNormalized),
 rawLicenseSha256:sha(licenseRaw),normalizedLicenseSha256:sha(licenseNormalized),
 sourceHadCRLF:sourceRaw.includes(Buffer.from('\r\n')),
 licenseHadCRLF:licenseRaw.includes(Buffer.from('\r\n'))};
const receipt={scope:'CEDAR_GO_NATIVE_MULTIPLATFORM_PRODUCER_N1',
 goToolchain:toolchain[1],sourceLFNormalizedSha256:sha(sourceNormalized),
 flags:['-trimpath','-buildvcs=false','-ldflags=-buildid='],targets:[]};
const artifacts=[];
for(const item of targets){
 const path=join(dst,'native',item.file);
 const env={...process.env,GOOS:item.goos,GOARCH:item.arch,CGO_ENABLED:'0'};
 const processResult=spawnSync('go',['build',...receipt.flags,'-o',path,fileURLToPath(source)],
  {encoding:'utf8',timeout:120000,env});
 assert.equal(processResult.status,0,item.name+': '+String(processResult.stderr).slice(0,2000));
 const bytes=await readFile(path);
 assert.ok(bytes.length>10000,'Suspicious native binary');
 const art={id:'artifact:'+item.name,url:'native/'+item.file,sha256:sha(bytes),
  size:bytes.length,mediaType:'application/octet-stream'};
 artifacts.push(art);
 receipt.targets.push({...item,sha256:art.sha256,size:art.size});
}
const license=await readFile(join(dst,'LICENSE'));
artifacts.push({id:'artifact:license',url:'LICENSE',sha256:sha(license),size:license.length,
 mediaType:'text/plain'});
const release='cedar:sha256:'+sha(JSON.stringify(artifacts));
const manifest={schema:1,release,artifacts,
 components:targets.map(t=>({id:'component:'+t.name,requires:[],
  artifacts:['artifact:'+t.name,'artifact:license']})),
 profiles:targets.map(t=>({id:t.name,job:'cedar.native.run',
  requires:['native','os:'+t.host,'arch:'+t.arch],roots:['component:'+t.name]}))};
for(const item of targets){
 const p=plan(manifest,{job:'cedar.native.run',profile:item.name,
  host:['native','os:'+item.host,'arch:'+item.arch],
  admittedProfiles:[item.name],admittedRelease:release});
 assert.equal(p.artifacts.length,2);
}
const bp=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
await writeFile(join(dst,'blueprint.json'),bp);
receipt.release=release;receipt.pin=sha(bp);receipt.profiles=manifest.profiles.map(x=>x.id);
receipt.executableMode='REVALIDATE_AND_STAGE_PER_HOST';
await writeFile(join(dst,'producer.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({...receipt,hostProvenance}));
