import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {chromium} from '../wasi-r0/node_modules/playwright/index.mjs';
const [rootArg,outArg]=process.argv.slice(2);
const root=resolve(rootArg),out=resolve(outArg);
await mkdir(out,{recursive:true});
const requests=[];
const server=createServer(async(req,res)=>{
 const pathName=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).replace(/^\//,'')||'index.html';
 const file=resolve(root,pathName);const row={path:pathName,status:404,size:0};
 try{
  if(!file.startsWith(root+sep)||!(await stat(file)).isFile())throw Error('Missing');
  const bytes=await readFile(file);row.status=200;row.size=bytes.length;
  const mime={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm',
    '.json':'application/json','.css':'text/css'}[extname(file)]??'application/octet-stream';
  res.writeHead(200,{'Content-Type':mime,'Content-Length':String(bytes.length)});
  res.end(bytes);
 }catch{res.writeHead(404,{'Content-Length':'0'});res.end();}
 requests.push(row);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser,report={scope:'ACTUAL_SIGNED_WIT_BROWSER',result:'FAIL'};
try{
 browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-dev-shm-usage']});
 const ctx=await browser.newContext({viewport:{width:980,height:600},serviceWorkers:'block'});
 const page=await ctx.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'load'});
 await page.locator('#result').waitFor({state:'visible',timeout:60000});
 const actual=await page.locator('#result').textContent();
 assert.equal(actual,'42|4294967295|0|Hello, 世界!');
 assert.deepEqual(errors,[]);
 const wasmReq=requests.filter(r=>r.path.endsWith('.wasm')&&r.status===200);
 assert.ok(wasmReq.length>0);
 await page.screenshot({path:join(out,'signed-browser.png'),fullPage:true});
 report={...report,result:'PASS',browser:browser.version(),actual,
   wasmRequests:wasmReq.length,wasmBytes:wasmReq.reduce((n,x)=>n+x.size,0),
   pageErrors:errors};
 await ctx.close();
}catch(e){report.firstFailure=String(e);throw e;}
finally{
 await writeFile(join(out,'signed-browser.json'),JSON.stringify({...report,requests},null,2)+'\n');
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
console.log(JSON.stringify(report));
