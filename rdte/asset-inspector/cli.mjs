#!/usr/bin/env node
import {lstat,readdir,readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {contract,inventory,inspect,safePath} from './core.mjs';
try {
  const [operation,rootArg,asset,width='32',height='40',frame='0',bank='0']=process.argv.slice(2);
  if(operation==='capabilities'){console.log(JSON.stringify(contract));process.exit(0);}
  if(!['inventory','inspect'].includes(operation)||!rootArg)throw Error('Use capabilities | inventory ROOT | inspect ROOT ASSET [WIDTH HEIGHT FRAME BANK]');
  const root=path.resolve(rootArg);if(await realpath(root)!==root||!(await lstat(root)).isDirectory())throw Error('Root must be a real canonical directory');
  const files=[];
  async function walk(dir,rel=''){for(const name of await readdir(dir)){if(name.startsWith('.'))continue;const p=rel?`${rel}/${name}`:name;safePath(p);const f=path.join(root,p),s=await lstat(f);if(s.isSymbolicLink())throw Error('Symlink refused');if(s.isDirectory())await walk(f,p);else if(s.isFile()){files.push({path:p,size:s.size});if(files.length>contract.limits.files)throw Error('Inventory limit');}else throw Error('Nonregular asset');}}
  await walk(root);const cat=inventory(files);
  const read=async p=>{safePath(p);const f=path.join(root,p),s=await lstat(f);if(!s.isFile()||s.isSymbolicLink()||s.size>contract.limits.fileBytes||await realpath(f)!==f)throw Error('Unsafe or oversized file');return new Uint8Array(await readFile(f));};
  console.log(JSON.stringify(operation==='inventory'?cat:await inspect(cat,read,{path:asset,width:Number(width),height:Number(height),frame:Number(frame),bank:Number(bank)})));
} catch(e){console.log(JSON.stringify({schemaVersion:1,ok:false,error:String(e.message??e)}));process.exitCode=2;}
