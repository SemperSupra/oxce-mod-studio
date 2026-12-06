// Real browser loads the exact Jco JS/Wasm artifacts restored by Cedar.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,stat,mkdir} from 'node:fs/promises';
import {resolve,join,sep,extname} from 'node:path';
import {chromium} from 'playwright';
const [rootArg,evidenceArg]=process.argv.slice(2);
assert.ok(rootArg&&evidenceArg);
const root=resolve(rootArg),out=resolve(evidenceArg);
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
 '.wasm':'application/wasm','.json':'application/json','.css':'text/css'};
const http=[];
const server=createServer(async(req,res)=>{
 const name=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).replace(/^\//,'')||'index.html';
 const path=resolve(root,name),row={name,bytes:0,status:404};
 try{
  if(!path.startsWith(root+sep))throw Error('Path escaped');
  if(!(await stat(path)).isFile())throw Error('No file');
  const bytes=await readFile(path);row.status=200;row.bytes=bytes.length;
  res.writeHead(200,{'Content-Type':mime[extname(path)]??'application/octet-stream',
   'Content-Length':String(bytes.length),'Cache-Control':'no-store'});
  res.end(bytes);
 }catch{res.writeHead(404,{'Content-Length':'0'});res.end();}
 http.push(row);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const address='http://127.0.0.1:'+server.address().port+'/';
let browser,report={scope:'ACTUAL_WIT_TYPED_BROWSER_COMPONENT',status:'FAIL',http};
try{
 browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-dev-shm-usage']});
 const context=await browser.newContext({viewport:{width:980,height:600},serviceWorkers:'block'});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 await page.goto(address,{waitUntil:'load'});
 await page.locator('#result').waitFor({state:'visible',timeout:60000});
 const output=await page.locator('#result').textContent();
 assert.equal(output,'42|0|0|Hello, Cedar!|Hello, 世界!');
 assert.deepEqual(errors,[]);
 await page.screenshot({path:join(out,'actual-browser.png'),fullPage:true});
 const bad=await context.request.get(address+'missing.wasm');
 assert.equal(bad.status(),404);
 const wasmRows=http.filter(x=>x.name.endsWith('.wasm')&&x.status===200);
 assert.ok(wasmRows.length>0,'No actual WASM body loaded by browser');
 report={...report,status:'PASS',browser:browser.version(),
  output,wasmRequests:wasmRows.length,wasmBodyBytes:wasmRows.reduce((n,x)=>n+x.bytes,0),
  pageErrors:errors,unknownRoute404:true};
 await context.close();
}catch(error){report.firstFailure=String(error);throw error;}
finally{
 await writeFile(join(out,'browser.json'),JSON.stringify(report,null,2)+'\n');
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
console.log(JSON.stringify({...report,http:undefined}));
