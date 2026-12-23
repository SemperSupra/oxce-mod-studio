// Independent SDL ABI mode and pixel readback, not stock game execution.
import {chromium,webkit,devices} from 'playwright';
import {PNG} from 'pngjs';
import {mkdir,writeFile} from 'node:fs/promises';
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
for(const target of ['sdl12','legacy']){
 const context=await browser.newContext({...device,serviceWorkers:'block'}),page=await context.newPage();
 const row={target,samples:[],errors:[],status:'NOT_RUN'};
 result.targets.push(row);
 page.on('pageerror',e=>row.errors.push(String(e)));
 page.on('crash',()=>row.errors.push('PAGE_CRASH'));
 try{
  await page.goto('http://127.0.0.1:8766/?target='+target,{waitUntil:'load',timeout:45000});
  await page.locator('#start').waitFor({state:'visible',timeout:45000});
  await page.waitForFunction(()=>!document.querySelector('#start').disabled,null,{timeout:45000});
  await page.locator('#start').tap({timeout:15000});
  for(let phase=0;phase<3;phase++){
   await page.waitForFunction(p=>window.__resizePhase===p,phase,{timeout:25000,polling:50});
   await page.waitForTimeout(150);
   const p=await page.locator('canvas').screenshot({path:evidence+'/'+target+'-phase-'+phase+'.png',timeout:5000});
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
 finally{await context.close();}
 console.log('ABI_RESULT',JSON.stringify(row));
}
await writeFile(evidence+'/result.json',JSON.stringify(result,null,2));
await browser.close();
assert.equal(result.targets[0].status,'PASS_REPEATED_VIDEO_MODE_ABI');
