// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import vm from 'node:vm';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t,bytes,serve){
  const files=[{url:'object.bin',size:bytes.length,sha256:hash(bytes)}];
  const release=hash(JSON.stringify(files)),stored=new Map(),events=new Map();
  const server=createServer((req,res)=>{
    if(req.url==='/precache.json'){
      res.setHeader('content-type','application/json');
      res.end(JSON.stringify({format:'oxce-workshop/precache/v1',release,files}));
    }else if(req.url==='/object.bin')serve(req,res);
    else{res.writeHead(404);res.end();}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const scope='http://127.0.0.1:'+server.address().port+'/';
  const cache={
    async match(url){const value=stored.get(url);return value?new Response(value.body,value.init):undefined;},
    async put(url,response){stored.set(url,{body:await response.arrayBuffer(),init:{status:response.status,headers:[...response.headers]}});},
    async delete(url){return stored.delete(url);}
  };
  const source=(await readFile(new URL('./shell-worker.js',import.meta.url),'utf8'))
    .replace('__RELEASE_ID__',release).replace('__BOOT_MANIFEST__','["object.bin"]');
  vm.runInNewContext(source,{
    self:{registration:{scope},location:{origin:new URL(scope).origin},clients:{async claim(){}},addEventListener(name,fn){events.set(name,fn);}},
    caches:{async open(){return cache;},async delete(){stored.clear();return true;}},
    crypto:webcrypto,TextEncoder,URL,Response,Request,Headers,fetch,Map,Uint8Array
  });
  return {
    stored,
    install(){let promise;events.get('install')({waitUntil(value){promise=value;}});return promise;},
    request(){let promise;events.get('fetch')({request:new Request(scope+'object.bin'),respondWith(value){promise=value;}});return promise;}
  };
}

test('worker serves an exact object from its verified cache',async t=>{
  const bytes=Buffer.from([11,22,33]);let requests=0;
  const host=await fixture(t,bytes,(_req,res)=>{requests++;res.setHeader('content-type','application/octet-stream');res.end(bytes);});
  await host.install();const response=await host.request();
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  assert.equal(response.headers.get('content-type'),'application/octet-stream');assert.equal(requests,1);
});

test('worker cancels an oversized stream and refuses its cache entry',async t=>{
  const total=128*1024;let sent=0,closed=false;
  const host=await fixture(t,Buffer.from([1]),(_req,res)=>{
    res.writeHead(200,{'content-type':'application/octet-stream'});
    const timer=setInterval(()=>{
      sent+=1024;res.write(Buffer.alloc(1024,2));
      if(sent===total){clearInterval(timer);res.end();}
    },3);
    res.on('close',()=>{closed=true;clearInterval(timer);});
  });
  await assert.rejects(host.install(),/Release object integrity failed/);
  for(let i=0;i<100&&!closed;i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(closed,true);assert.ok(sent>0&&sent<total);assert.equal(host.stored.size,0);
});
