// One actual browser instance, many typed WIT calls; no synthetic browser result.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {join,resolve,sep,extname} from 'node:path';
import {chromium} from '../wasi-r0/node_modules/playwright/index.mjs';
const [rootArg,outArg]=process.argv.slice(2);
const root=resolve(rootArg),out=resolve(outArg);await mkdir(out,{recursive:true});
const hits=[];
const srv=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 const name=decodeURIComponent(path).replace(/^\//,'')||'index.html';
 const file=resolve(root,name);const row={name,status:404,bytes:0};
 try{
  if(!file.startsWith(root+sep)||!(await stat(file)).isFile())throw Error('Missing');
  const bytes=await readFile(file);row.status=200;row.bytes=bytes.length;
  const mime={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm'}[extname(file)]??'application/octet-stream';
  res.writeHead(200,{'Content-Type':mime,'Content-Length':String(bytes.length)});
  res.end(bytes);
 }catch{res.writeHead(404,{'Content-Length':'0'});res.end();}
 hits.push(row);
});
await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
let browser,report={scope:'SIGNED_WIT_BROWSER_PROPERTY_CAMPAIGN',result:'FAIL'};
try{
 browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-dev-shm-usage']});
 const ctx=await browser.newContext({viewport:{width:950,height:500},serviceWorkers:'block'});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+srv.address().port+'/',{waitUntil:'load'});
 const data=await page.evaluate(async()=>{
  const mod=await import('./web/math.js');
  let s=0x5eed1234,errors=[],count=0;
  const next=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s;};
  for(let i=0;i<512;i++){
   const a=next(),b=next();
   const expected=(a+b)>>>0,actual=mod.add(a|0,b|0)>>>0;
   if(actual!==expected&&errors.length<8)errors.push({a,b,expected,actual,index:i});
   count++;
  }
  const texts=['Cedar','世界','🚀',''].map(x=>mod.greet(x)==='Hello, '+x+'!');
  return {count,mismatches:errors,strings:texts};
 });
 assert.equal(data.count,512);
 assert.deepEqual(data.mismatches,[]);assert.ok(data.strings.every(Boolean));
 assert.deepEqual(errors,[]);
 const wasm=hits.filter(x=>x.name.endsWith('.wasm')&&x.status===200);assert.ok(wasm.length);
 report={...report,result:'PASS',browser:browser.version(),properties:data,
   wasmRequests:wasm.length,wasmBytes:wasm.reduce((n,x)=>n+x.bytes,0),pageErrors:errors};
 await ctx.close();
}catch(e){report.firstFailure=String(e);throw e;}
finally{
 await writeFile(join(out,'browser-property.json'),JSON.stringify({...report,hits},null,2)+'\n');
 if(browser)await browser.close();
 await new Promise(ok=>srv.close(ok));
}
console.log(JSON.stringify({...report,hits:undefined}));
