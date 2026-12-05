import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
const evidence=process.env.EVIDENCE_DIR;if(!evidence)throw Error('EVIDENCE_DIR required');await mkdir(evidence,{recursive:true});
const variant=process.env.ENGINE_VARIANT||'stock';if(!['stock','modlab'].includes(variant))throw Error('Unknown variant');
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});const results=[];
try{
 for(const mode of variant==='stock'?['help','game']:['help','game','validate','invalid']){
  const page=await browser.newPage({viewport:{width:720,height:700}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{globalThis.__sound={polls:0,nonzero:0,peak:0};const original=AudioNode.prototype.connect;const tapped=new WeakSet();
   AudioNode.prototype.connect=function(destination,...args){const result=original.call(this,destination,...args);if(destination!==this.context.destination||tapped.has(this))return result;tapped.add(this);const a=this.context.createAnalyser();a.fftSize=2048;const mute=this.context.createGain();mute.gain.value=0;original.call(this,a);original.call(a,mute);original.call(mute,this.context.destination);const values=new Float32Array(2048);setInterval(()=>{a.getFloatTimeDomainData(values);__sound.polls++;for(const x of values){__sound.peak=Math.max(__sound.peak,Math.abs(x));if(Math.abs(x)>0.00001)__sound.nonzero++;}},20);return result;};});
  try{
   await page.goto(`http://127.0.0.1:8080/engine-smoke.html?mode=${mode}&variant=${variant}`);
   await page.waitForFunction(()=>!document.querySelector('#start').disabled||globalThis.__failure,undefined,{timeout:120000});
   if(await page.locator('#start').isEnabled())await page.locator('#start').click();
   if(mode!=='game')await page.waitForFunction(()=>globalThis.__exit!==null||globalThis.__failure,undefined,{timeout:90000});
   else await page.waitForFunction(()=>{if(globalThis.__failure||globalThis.__exit!==null)return true;try{return /OpenXcom started successfully!|\[(ERROR|FATAL)\]/.test(__runtime.FS.readFile('/runtime/user/openxcom.log',{encoding:'utf8'}))}catch{return false}},undefined,{timeout:90000});
   await page.waitForTimeout(mode==='game'?5000:300);
  }catch(e){errors.push(String(e))}
  await page.screenshot({path:`${evidence}/engine-${mode}.png`});
  const observed=await page.evaluate(()=>{let log=null,trace=null;try{log=__runtime.FS.readFile('/runtime/user/openxcom.log',{encoding:'utf8'})}catch{}try{trace=__runtime.FS.readFile('/runtime/diagnostics/compile.jsonl',{encoding:'utf8'})}catch{}return {output:globalThis.__output,failure:globalThis.__failure,exit:globalThis.__exit,preRunExports:globalThis.__preRunExports,verifiedBlobImport:globalThis.__verifiedBlobImport,identity:globalThis.__identity,negativeFixture:globalThis.__negativeFixture,log,trace,sound:globalThis.__sound}});
  results.push({mode,observed,errors,completeGame:'NOT_QUALIFIED',humanListening:'NOT_RUN'});
  if(observed.log)await writeFile(`${evidence}/engine-${mode}.log`,observed.log);
  if(observed.trace)await writeFile(`${evidence}/engine-${mode}-compile.jsonl`,observed.trace);
  await page.close();
 }
 await writeFile(`${evidence}/browser-engine.json`,JSON.stringify({results},null,2));
 const help=results[0],game=results[1];
 if(help.errors.length||help.observed.failure||help.observed.exit!==0||!help.observed.preRunExports||!help.observed.verifiedBlobImport||!help.observed.output.some(x=>x.includes('Usage: openxcom')))throw Error('Actual engine command-line/lifecycle did not pass');
 if(game.errors.length||game.observed.failure||!game.observed.log?.includes('OpenXcom started successfully!')||/\[(ERROR|FATAL)\]/.test(game.observed.log))throw Error('Actual engine diagnostic startup did not pass');
 if(variant==='modlab'){
  for(const row of results.slice(1)){
   if(!row.observed.trace?.endsWith('\n'))throw Error('Missing or truncated native compiler trace');
   const events=row.observed.trace.trimEnd().split('\n').map(JSON.parse);
   for(const [i,event] of events.entries())if(event.schema!==1||event.sequence!==i+1||event.correlation_id!=='browser-modlab-'+row.mode)throw Error('Native trace identity/sequence mismatch');
   const phase=row.mode==='game'?'Game::loadMods':'validate-rulesets';
   const outcome=row.mode==='invalid'?'exception':'success';
   if(!events.some(e=>e.kind==='phase-end'&&e.phase===phase&&e.outcome===outcome))throw Error('Native loader phase result missing');
  }
  const valid=results.find(r=>r.mode==='validate'),invalid=results.find(r=>r.mode==='invalid');
  if(valid.errors.length||valid.observed.failure||valid.observed.exit!==0||!valid.observed.output.some(x=>x.includes('OXCE ruleset validation succeeded.')))throw Error('Native WASM validation did not pass');
  if(invalid.errors.length||invalid.observed.failure||invalid.observed.exit!==1||!invalid.observed.output.some(x=>x.includes('OXCE ruleset validation failed:')))throw Error('Native WASM invalid-rule control did not fail as expected');
 }
}finally{await browser.close()}
