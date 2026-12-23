// Independent SDL ABI mode and pixel readback, not stock game execution.
import {chromium,webkit,devices} from 'playwright';
import {PNG} from 'pngjs';
import {mkdir,writeFile,appendFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const evidence=process.env.EVIDENCE_DIR,kind=process.env.MOBILE_ENGINE;
assert.ok(evidence&&['chromium','webkit'].includes(kind));
await mkdir(evidence,{recursive:true});
const browser=await (kind==='chromium'?chromium:webkit).launch({headless:true});
const {defaultBrowserType,...device}=devices[kind==='chromium'?'Pixel 7':'iPhone 13'];
const result={kind,physicalDevice:false,targets:[]};
function color(png,phase){
 const {data,width,height}=PNG.sync.read(png);let dominant=0,white=0,opaque=0;
 for(let i=0;i<data.length;i+=4){
  const rgb=[data[i],data[i+1],data[i+2]];
  if(data[i+3]!==0)opaque++;
  if(rgb[phase]>100&&rgb[phase]>rgb[(phase+1)%3]+60&&rgb[phase]>rgb[(phase+2)%3]+60)dominant++;
  if(rgb.every(x=>x>140))white++;
 }
 return {width,height,dominant:dominant/(width*height),white:white/(width*height),opaque:opaque/(width*height)};
}
const tests=process.env.ABI_ARM==='audiooff'?
  [['sdl12-0','off',3],['sdl12-1','off',3]]:
  process.env.ABI_ARM==='dpr1'?
  [['sdl12-0','on',1],['sdl12-1','on',1]]:
  [['sdl12-0','on',device.deviceScaleFactor],['sdl12-1','on',device.deviceScaleFactor],['legacy','on',device.deviceScaleFactor]];
for(const [target,audio,dpr] of tests){
 const key=target+'-'+audio+'-dpr'+dpr;
 const context=await browser.newContext({...device,deviceScaleFactor:dpr,serviceWorkers:'block'}),page=await context.newPage();
 const row={key,target,audio,dpr,samples:[],errors:[],status:'NOT_RUN'};
 page.on('console',m=>{const line=m.text();console.log(key,line);void appendFile(evidence+'/'+key+'.log',line+'\n').catch(e=>console.log('TRACE_WRITE_ERROR',String(e)));});
 result.targets.push(row);
 page.on('pageerror',e=>row.errors.push(String(e.stack||e)));
 page.on('crash',()=>row.errors.push('PAGE_CRASH'));
 try{
  await page.goto('http://127.0.0.1:8766/?target='+target+'&audio='+audio,{waitUntil:'load',timeout:45000});
  await page.locator('#start').waitFor({state:'visible',timeout:45000});
  await page.waitForFunction(()=>!document.querySelector('#start').disabled,null,{timeout:45000});
  await page.locator('#start').tap({timeout:15000});
  for(let phase=0;phase<3;phase++){
   await page.waitForFunction(p=>window.__resizePhase===p,phase,{timeout:16000,polling:50});
   await page.waitForTimeout(150);
   const p=await page.locator('canvas').screenshot({path:evidence+'/'+key+'-phase-'+phase+'.png',timeout:5000});
   const h=await page.evaluate(()=>window.__resizeHistory);
   assert.equal(h.at(-1).phase,phase);assert.equal(h.at(-1).w,640);assert.equal(h.at(-1).h,phase===1?480:400);assert.equal(h.at(-1).bpp,8);
   const stats=color(p,phase);row.samples.push({history:h.at(-1),stats,sha256:createHash('sha256').update(p).digest('hex')});
   assert.ok(stats.dominant>.5&&stats.white>.005&&stats.opaque>.8,'missing expected phase color/palette mark');
  }
  await page.waitForFunction(()=>window.__resizeDone===true,null,{timeout:20000});
  Object.assign(row,await page.evaluate(()=>({history:window.__resizeHistory,output:window.__output,failure:window.__failure})));
  assert.ok(!row.failure&&row.errors.length===0&&row.output.some(x=>x==='SDL_RESIZE_PASS'));
  row.status='PASS_REPEATED_VIDEO_MODE_ABI';
 }catch(e){row.status='FAIL_OR_INCONCLUSIVE';row.failure=String(e);try{const final=await Promise.race([page.evaluate(()=>({history:window.__resizeHistory,output:window.__output,probeFailure:window.__failure})),new Promise(r=>setTimeout(()=>r({readback:'timeout'}),3000))]);Object.assign(row,final)}catch(e){row.readbackError=String(e)}}
 finally{await writeFile(evidence+'/result.json',JSON.stringify(result,null,2));await Promise.race([context.close(),new Promise(r=>setTimeout(r,5000))]);}
 console.log('ABI_RESULT',JSON.stringify(row));
}
await writeFile(evidence+'/result.json',JSON.stringify(result,null,2));
await Promise.race([browser.close(),new Promise(r=>setTimeout(r,5000))]);
assert.equal(result.targets.find(r=>r.target==='sdl12-1')?.status,'PASS_REPEATED_VIDEO_MODE_ABI');
if(result.targets.some(r=>r.target==='legacy'))assert.equal(result.targets.find(r=>r.target==='legacy').status,'PASS_REPEATED_VIDEO_MODE_ABI');
