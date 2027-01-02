import {chromium} from 'playwright';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {deepStrictEqual} from 'node:assert';
import {parseAllDocuments} from 'yaml';
import {installAudioCapture,saveCapturedAudio} from './audio-capture.mjs';
const evidence=process.env.EVIDENCE_DIR;if(!evidence)throw Error('EVIDENCE_DIR required');await mkdir(evidence,{recursive:true});
const variant=process.env.ENGINE_VARIANT||'stock';if(!['stock','modlab'].includes(variant))throw Error('Unknown variant');
const bundle=process.env.ENGINE_BUNDLE||'asyncify';if(!['asyncify','jspi'].includes(bundle))throw Error('Unknown bundle');
const results=[];
const liveModes=['game','load','menu-load','quit'];
const fixtureBytes=await readFile(new URL('./fixtures/native-strategic-save.asav',import.meta.url));
const fixture=JSON.parse(await readFile(new URL('./fixtures/native-strategic-save.json',import.meta.url),'utf8'));
if(createHash('sha256').update(fixtureBytes).digest('hex')!==fixture.sha256)throw Error('Native fixture source identity differs');
function campaignState(save){
 const documents=parseAllDocuments(save);for(const d of documents)if(d.errors.length)throw d.errors[0];
 const games=documents.map(d=>d.toJSON()).filter(d=>d&&Array.isArray(d.bases));if(games.length!==1)throw Error('Missing native campaign state');
 return games[0];
}
const nativeState=campaignState(fixtureBytes.toString('utf8'));
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader',...(bundle==='jspi'?['--enable-features=WebAssemblyJSPI']:[])]});
try{
 for(const mode of variant==='stock'?['help',...liveModes]:['help',...liveModes,'validate','invalid']){
  const page=await browser.newPage({viewport:{width:720,height:700}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await installAudioCapture(page);
  let campaign=null,audio=null;
  try{
   await page.goto(`http://127.0.0.1:8080/engine-smoke.html?mode=${mode}&variant=${variant}&bundle=${bundle}`);
   await page.waitForFunction(()=>!document.querySelector('#start').disabled||globalThis.__failure,undefined,{timeout:120000});
   if(await page.locator('#start').isEnabled())await page.locator('#start').click();
   if(!liveModes.includes(mode))await page.waitForFunction(()=>globalThis.__exit!==null||globalThis.__failure,undefined,{timeout:90000});
   else await page.waitForFunction(()=>{if(globalThis.__failure||globalThis.__exit!==null)return true;try{return /OpenXcom started successfully!|\[(ERROR|FATAL)\]/.test(__runtime.FS.readFile('/runtime/user/openxcom.log',{encoding:'utf8'}))}catch{return false}},undefined,{timeout:90000});
   await page.waitForTimeout(liveModes.includes(mode)?5000:300);
   if(mode==='game'&&await page.evaluate(()=>!__failure&&__exit===null)){
    await page.screenshot({path:`${evidence}/engine-main-menu.png`});
    await page.evaluate(()=>{__pcm.enabled=true});
    const canvas=page.locator('#canvas');
    const click=async(x,y)=>{await canvas.click({position:{x,y}});await page.waitForTimeout(1200)};
    // These are the observed stock 640x400 controls from the native baseline.
    await click(220,200);await page.screenshot({path:`${evidence}/engine-difficulty.png`});
    await click(320,82);await click(238,344);await page.screenshot({path:`${evidence}/engine-first-site.png`});
    await click(320,205);await page.screenshot({path:`${evidence}/engine-base-name.png`});
    // Stock BaseNameState has a 127-pixel big-font input; longer test names
    // are intentionally refused by TextEdit::exceedsMaxWidth.
    await page.keyboard.type('Web Base',{delay:50});await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    await page.keyboard.press('F5');
    await page.waitForFunction(()=>{try{return __runtime.FS.stat('/runtime/user/signal-frontier/_quick_.asav').size>0}catch{return false}},undefined,{timeout:20000});
    const save=await page.evaluate(()=>__runtime.FS.readFile('/runtime/user/signal-frontier/_quick_.asav',{encoding:'utf8'}));
    await writeFile(`${evidence}/engine-new-game.asav`,save);
    const g=campaignState(save),b=g.bases[0];
    if(g.bases.length!==1||b.name!=='Web Base'||b.facilities?.length!==5||b.soldiers?.length!==4||b.scientists!==4||b.crafts?.length!==1)throw Error('Native saved campaign does not match the observed UI journey');
    campaign={source:'native-generated save after actual pointer/keyboard input',base:b.name,facilities:b.facilities.length,soldiers:b.soldiers.length,scientists:b.scientists,crafts:b.crafts.length,funds:g.funds};
    await page.waitForTimeout(4000);audio=await saveCapturedAudio(page,`${evidence}/engine-campaign-audio.wav`);
    if(audio.recording!=='NATIVE_ENGINE_OUTPUT'||!audio.nonzero)throw Error('Native campaign audio did not reach the browser output graph');
    await page.screenshot({path:`${evidence}/engine-campaign.png`});
    await page.keyboard.press('Escape');await page.waitForTimeout(1200);
    await page.screenshot({path:`${evidence}/engine-pause.png`});
    await click(256,166);await page.screenshot({path:`${evidence}/engine-save-list.png`});
    await click(200,92);await page.keyboard.type('browser-menu',{delay:50});await page.keyboard.press('Enter');
    await page.waitForFunction(()=>{try{return __runtime.FS.stat('/runtime/user/signal-frontier/browser-menu.sav').size>0}catch{return false}},undefined,{timeout:20000});
    const manual=await page.evaluate(()=>__runtime.FS.readFile('/runtime/user/signal-frontier/browser-menu.sav',{encoding:'utf8'}));
    await writeFile(`${evidence}/engine-manual-save.sav`,manual);
    const manualState=campaignState(manual);deepStrictEqual(manualState.bases,g.bases);deepStrictEqual(manualState.funds,g.funds);
    campaign.manualSave={path:'browser-menu.sav',sha256:createHash('sha256').update(manual).digest('hex'),source:'Actual Pause → Save Game → new slot → typed filename → Enter',comparison:'Entire parsed bases/funds equal the same campaign quicksave'};
    await page.waitForTimeout(500);await page.keyboard.press('Escape');await page.waitForTimeout(1200);
    await click(256,210);await page.screenshot({path:`${evidence}/engine-return-confirm.png`});
    await click(126,300);await page.screenshot({path:`${evidence}/engine-return-menu.png`});
    await click(420,312);
    await page.waitForFunction(()=>globalThis.__exit!==null||globalThis.__failure,undefined,{timeout:15000});
   }
   if(['load','menu-load'].includes(mode)&&await page.evaluate(()=>!__failure&&__exit===null)){
    if(mode==='menu-load'){
     await page.locator('#canvas').click({position:{x:220,y:256}});await page.waitForTimeout(1200);
     await page.screenshot({path:`${evidence}/engine-load-list.png`});
     await page.locator('#canvas').click({position:{x:200,y:92}});await page.waitForTimeout(1500);
    }
    await page.keyboard.press('F5');
    await page.waitForFunction(()=>{try{return __runtime.FS.stat('/runtime/user/signal-frontier/_quick_.asav').size>0}catch{return false}},undefined,{timeout:20000});
    const save=await page.evaluate(()=>__runtime.FS.readFile('/runtime/user/signal-frontier/_quick_.asav',{encoding:'utf8'}));
    const unchanged=await page.evaluate(()=>Array.from(__runtime.FS.readFile('/runtime/user/signal-frontier/incoming.asav')));
    if(createHash('sha256').update(Buffer.from(unchanged)).digest('hex')!==fixture.sha256)throw Error('Loading changed the imported native save');
    await writeFile(`${evidence}/engine-${mode}.asav`,save);
    const actual=campaignState(save);deepStrictEqual(actual.bases,nativeState.bases);deepStrictEqual(actual.funds,nativeState.funds);
    campaign={source:mode==='load'?'native -load followed by actual F5':'native Load Game menu and save-list pointer input followed by actual F5',
     importedSha256:fixture.sha256,importUnchanged:true,comparison:'Entire parsed bases and funds equal the native baseline',bases:actual.bases.length,funds:actual.funds};
   }
   if(mode==='quit'&&await page.evaluate(()=>!__failure&&__exit===null)){
    await page.locator('#canvas').click({position:{x:420,y:312}});
    await page.waitForFunction(()=>globalThis.__exit!==null||globalThis.__failure,undefined,{timeout:15000});
   }
  }catch(e){errors.push(String(e))}
  await page.screenshot({path:`${evidence}/engine-${mode}.png`});
  const observed=await page.evaluate(()=>{let log=null,trace=null,config=null;
   // Existing parent directories were created in preRun. Avoid constructing a
   // native-backed ErrnoError for an absent optional file after EXIT_RUNTIME.
   if(globalThis.__runtime){const FS=__runtime.FS;if(FS.readdir('/runtime/user').includes('openxcom.log'))log=FS.readFile('/runtime/user/openxcom.log',{encoding:'utf8'});if(FS.readdir('/runtime/diagnostics').includes('compile.jsonl'))trace=FS.readFile('/runtime/diagnostics/compile.jsonl',{encoding:'utf8'});if(FS.readdir('/runtime/config').includes('options.cfg'))config=FS.readFile('/runtime/config/options.cfg',{encoding:'utf8'})}
   return {output:globalThis.__output,failure:globalThis.__failure,exit:globalThis.__exit,preRunExports:globalThis.__preRunExports,verifiedBlobImport:globalThis.__verifiedBlobImport,identity:globalThis.__identity,inputIdentity:globalThis.__input?{source:__input.gameSource,archiveSha256:__input.pipeline.sourceArchiveSHA256,files:__input.files.length}:null,nativeFixture:globalThis.__nativeFixture,negativeFixture:globalThis.__negativeFixture,log,trace,config,sound:globalThis.__sound}});
  results.push({mode,observed,campaign,audio,errors,completeGame:'NOT_QUALIFIED',humanListening:'NOT_RUN'});
  if(observed.log)await writeFile(`${evidence}/engine-${mode}.log`,observed.log);
  if(observed.trace)await writeFile(`${evidence}/engine-${mode}-compile.jsonl`,observed.trace);
  if(observed.config)await writeFile(`${evidence}/engine-${mode}-options.cfg`,observed.config);
  await page.close();
 }
 await writeFile(`${evidence}/browser-engine.json`,JSON.stringify({schema:1,browser:browser.version(),driver:process.version,variant,bundle,results},null,2));
 const help=results[0],game=results[1];
 if(help.errors.length||help.observed.failure||help.observed.exit!==0||!help.observed.preRunExports||!help.observed.verifiedBlobImport||!help.observed.output.some(x=>x.includes('Usage: openxcom')))throw Error('Actual engine command-line/lifecycle did not pass');
 if(game.errors.length||game.observed.failure||!game.campaign?.manualSave||game.observed.exit!==0||!game.audio?.nonzero||!game.observed.log?.includes('OpenXcom started successfully!')||/\[(ERROR|FATAL)\]/.test(game.observed.log))throw Error('Actual engine diagnostic campaign/save/quit journey did not pass');
 for(const mode of ['load','menu-load']){
  const row=results.find(r=>r.mode===mode);
  if(row.errors.length||row.observed.failure||!row.campaign||/\[(ERROR|FATAL)\]/.test(row.observed.log))throw Error('Actual native-save import/load parity did not pass: '+mode);
 }
 const quit=results.find(r=>r.mode==='quit');
 if(quit.errors.length||quit.observed.failure||quit.observed.exit!==0)throw Error('Actual game Quit did not complete native cleanup');
 if(variant==='modlab'){
  for(const row of results.slice(1)){
   if(!row.observed.trace?.endsWith('\n'))throw Error('Missing or truncated native compiler trace');
   const events=row.observed.trace.trimEnd().split('\n').map(JSON.parse);
   for(const [i,event] of events.entries())if(event.schema!==1||event.sequence!==i+1||event.correlation_id!=='browser-modlab-'+row.mode)throw Error('Native trace identity/sequence mismatch');
   const phase=liveModes.includes(row.mode)?'Game::loadMods':'validate-rulesets';
   const outcome=row.mode==='invalid'?'exception':'success';
   if(!events.some(e=>e.kind==='phase-end'&&e.phase===phase&&e.outcome===outcome))throw Error('Native loader phase result missing');
  }
  const valid=results.find(r=>r.mode==='validate'),invalid=results.find(r=>r.mode==='invalid');
  if(valid.errors.length||valid.observed.failure||valid.observed.exit!==0||!valid.observed.output.some(x=>x.includes('OXCE ruleset validation succeeded.')))throw Error('Native WASM validation did not pass');
  if(invalid.errors.length||invalid.observed.failure||invalid.observed.exit!==1||!invalid.observed.output.some(x=>x.includes('OXCE ruleset validation failed:')))throw Error('Native WASM invalid-rule control did not fail as expected');
 }
}finally{await browser.close()}
