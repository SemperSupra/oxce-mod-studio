import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import yauzl from 'yauzl';

const project=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const root=resolve(project,'../..');
const vsix=resolve(root,'.vscode/extensions/visual-editors-web-0.1.0.vsix');
const sha=b=>createHash('sha256').update(b).digest('hex');
const evidence=JSON.parse(await readFile(resolve(project,'evidence/qualification.json'),'utf8'));
const bytes=await readFile(vsix);
if(sha(bytes)!==evidence.vsixSha256)throw Error('VSIX digest differs from qualification record');
const installer=await readFile(resolve(root,'.devcontainer/install-oxce-studio.sh'),'utf8');
if(!installer.includes("visual_digest='"+sha(bytes)+"'"))throw Error('Installer digest differs');
const expected=['extension.js','web/index.html','web/app.js','web/style.css','web/standalone.js','web/sw.js','web/manifest.webmanifest','web/icon-192.png','web/icon-512.png'];
const seen=new Set();
await new Promise((ok,fail)=>yauzl.fromBuffer(bytes,{lazyEntries:true},(err,zip)=>{
  if(err)return fail(err);
  zip.on('error',fail);zip.on('end',ok);
  zip.on('entry',entry=>{
    const prefix='extension/dist/';
    if(!entry.fileName.startsWith(prefix)){zip.readEntry();return;}
    const name=entry.fileName.slice(prefix.length);
    if(!expected.includes(name))return fail(Error('Unexpected packaged file '+name));
    zip.openReadStream(entry,async(err,stream)=>{
      if(err)return fail(err);
      try{
        const parts=[];for await(const part of stream)parts.push(part);
        const built=await readFile(resolve(project,'dist',name));
        if(!built.equals(Buffer.concat(parts)))throw Error('Build differs from qualified VSIX: '+name);
        seen.add(name);zip.readEntry();
      }catch(e){fail(e);}
    });
  });zip.readEntry();
}));
if(seen.size!==expected.length)throw Error('Incomplete VSIX');
console.log('Workspace VSIX, installer and rebuilt bundle match '+sha(bytes));
