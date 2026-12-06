#!/usr/bin/env node
// Disposable loopback origin. No separate site tree, mutable application data,
// cross-origin credentials, production TLS/auth or automatic release discovery.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { extname,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDistribution } from './store.mjs';

const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml',
  '.webmanifest':'application/manifest+json','.jpg':'image/jpeg','.jpeg':'image/jpeg',
  '.gif':'image/gif','.ico':'image/x-icon','.woff2':'font/woff2','.txt':'text/plain'};
export function cabinPath(target){
  if(typeof target!=='string'||!target.startsWith('/')||target.startsWith('//'))return null;
  const raw=target.split('?')[0];
  if(/%2f|%5c/i.test(raw)||raw.includes('#'))return null;
  let name;
  try{name=decodeURIComponent(raw.slice(1));}catch{return null;}
  if(name==='')return 'index.html';
  if(name.split('/').some(p=>!p||p==='.'||p==='..')||/[\\%?#:\u0000-\u001f\u007f]/u.test(name))return null;
  return name;
}
export function createCabinHandler(distribution,{outage=()=>false,phase=()=>null,observe=()=>{},allowed=null}={}){
  const paths=new Map(distribution.plan.artifacts.map(f=>[f.url,f]));
  return async (req,res)=>{
    const name=cabinPath(req.url);
    const row={phase:phase(),path:name,status:0,bodyBytes:0,digest:null,method:req.method};
    res.once('finish',()=>observe(row));
    function empty(status,extra={}){
      row.status=status;res.writeHead(status,{'Content-Length':'0','Cache-Control':'no-store',...extra});res.end();
    }
    if(outage()){empty(503);return;}
    if(req.method!=='GET'&&req.method!=='HEAD'){empty(405,{Allow:'GET, HEAD'});return;}
    if(name===null||!paths.has(name)||(allowed&&!allowed.has(name))){empty(404);return;}
    const f=paths.get(name);row.digest=f.sha256;
    let bytes;
    try{bytes=await distribution.read(name);}
    catch{empty(502);return;}
    row.status=200;row.bodyBytes=req.method==='HEAD'?0:bytes.length;
    res.writeHead(200,{'Content-Type':mime[extname(name)]??'application/octet-stream',
      'Cache-Control':'no-store','Content-Length':String(bytes.length)});
    res.end(req.method==='HEAD'?undefined:bytes);
  };
}
async function main(args){
  if(args.length!==3&&args.length!==4)throw Error('Usage: origin.mjs BLUEPRINT TRUSTED_SHA256 STORE_OR_MIRROR [PORT]');
  const [blueprint,pin,source,port='0']=args;
  assert.ok(/^\d{1,5}$/.test(port)&&Number(port)<=65535,'Invalid port');
  const distribution=await openDistribution(blueprint,pin,source);
  const server=createServer(createCabinHandler(distribution));
  await new Promise((ok,no)=>{server.once('error',no);server.listen(Number(port),'127.0.0.1',ok);});
  console.log(JSON.stringify({scope:'CEDAR_LOOPBACK_ORIGIN',url:'http://127.0.0.1:'+server.address().port+'/',
    release:distribution.plan.release,blueprintSha256:pin,source:distribution.mode,preMaterialized:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
}
