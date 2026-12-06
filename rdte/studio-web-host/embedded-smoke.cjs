/* Actual installed Code OSS extension -> bound workshop -> compiled engines. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const {createHash, createPublicKey} = require('node:crypto');
const {createRequire} = require('node:module');
const {spawn} = require('node:child_process');
const {pathToFileURL} = require('node:url');

const output = path.resolve(process.env.STUDIO_HOST_OUTPUT);
const source = path.resolve(process.env.STUDIO_SOURCE);
const runtime = path.resolve(process.env.RUNTIME_SOURCE);
const requireStudio = createRequire(path.join(source,'rdte/studio-workspace/packages/weapon-editor/package.json'));
const {chromium, expect} = requireStudio('playwright/test');
const {parseAllDocuments} = requireStudio('yaml');
const evidence = path.join(output,'embedded-evidence');fs.mkdirSync(evidence,{recursive:true});
const sha = value => createHash('sha256').update(value).digest('hex');
const assembly = JSON.parse(fs.readFileSync(path.join(output,'embedded-assembly-receipt.json'),'utf8'));
const site = path.join(output,'site'), workshop = path.join(site,'workshop');
const release = JSON.parse(fs.readFileSync(path.join(workshop,'release.json'),'utf8'));
let sourceManifest = JSON.parse(fs.readFileSync(path.join(workshop,release.sourceSnapshot.url),'utf8'));
const projectId = sourceManifest.projectId;
const sourceFile = 'user/mods/signal-frontier/Ruleset/10-core.rul';
const origin = 'https://localhost:3298';
let workshopUrl = origin+'/workshop/', campaignId = 'studio-embedded-qa', expectedArchive = assembly.gameArchiveSha256;
const cert = fs.readFileSync(process.env.STUDIO_TLS_CERT);
const tlsPin = createHash('sha256').update(createPublicKey(cert).export({format:'der',type:'spki'})).digest('base64');
const tls = {cert,key:fs.readFileSync(process.env.STUDIO_TLS_KEY)};
const servers=[], logs=[], pageErrors=[], blockedRequests=[];
const result={schema:1,scope:'ACTUAL_CODEOSS_EXTENSION_EMBEDDED_STOCK_MODLAB',result:'FAIL',
  missionSourceGate:'BLOCKED',completeGame:'NOT_QUALIFIED',humanListening:'NOT_RUN',humanAcceptance:'NOT_RUN',
  authoredEditRebuild:'NOT_RUN',canonicalPrivateGit:'NOT_RUN',runs:[],inputs:assembly.inputs};
let browser,context,client,page,game,installAudioCapture,saveCapturedAudio,inspectCompileTrace,projectBinding;

function serve(root,port,main=false) {
  const server=https.createServer(tls,(request,response)=>{
    try {
      const url=new URL(request.url,origin);
      if(main && url.pathname==='/studio/host-config.json') {
        response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
        response.end(JSON.stringify({webviewEndpoint:'https://{{uuid}}.localhost:3299/'}));return;
      }
      const name=decodeURIComponent(url.pathname).replace(/^\//,'')+(url.pathname.endsWith('/')?'index.html':'');
      const file=path.resolve(root,name);
      if(!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())throw Error('Missing file');
      const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json',
        '.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2',
        '.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
      response.writeHead(200,{'Content-Type':mime[path.extname(file)]??'application/octet-stream',
        'Cache-Control':'no-cache','Cross-Origin-Resource-Policy':'cross-origin'});
      fs.createReadStream(file).pipe(response);
    }catch{response.writeHead(404);response.end('Not found');}
  });
  servers.push(server);return new Promise(resolve=>server.listen(port,'0.0.0.0',resolve));
}
async function snapshot() {
  return client.evaluate(async id=>{
    const {openIndexedStore}=await import('/studio/repository/indexeddb.mjs');
    const {openStoredRepository}=await import('/studio/repository/index.mjs');
    const store=await openIndexedStore();
    try {const s=await(await openStoredRepository({store,projectId:id})).snapshot();return {...s,files:s.files.map(({bytes,...f})=>f)};}
    finally{store.close();}
  },projectId);
}
async function command(name,...args) {
  return page.evaluate(async({name,args})=>{const h=await import('/studio/main.mjs');await h.ready;return h.workbenchCommands.executeCommand(name,...args);},{name,args});
}
async function screenshot(name) {await page.screenshot({path:path.join(evidence,name+'.png'),fullPage:true});}
async function click(x,y) {
  await game.locator('#canvas').scrollIntoViewIfNeeded();
  const b=await game.locator('#canvas').boundingBox();assert.ok(b?.width>=320&&b?.height>=200,'Usable embedded game geometry');
  await page.mouse.click(b.x+x*b.width/640,b.y+y*b.height/400);await page.waitForTimeout(1000);
}
async function exportFile(selector,name,extension) {
  const pending=page.waitForEvent('download');await game.locator(selector).click();
  const file=await pending,destination=path.join(evidence,name+extension);
  if(extension==='.asav')assert.equal(file.suggestedFilename(),'_quick_.asav');
  await file.saveAs(destination);return fs.readFileSync(destination);
}
function decodeGame(bytes) {
  const documents=parseAllDocuments(bytes.toString());for(const d of documents)assert.equal(d.errors.length,0);
  const games=documents.map(d=>d.toJSON()).filter(d=>d&&Array.isArray(d.bases));assert.equal(games.length,1);return games[0];
}
async function save(name) {
  await game.locator('#canvas').focus();await page.keyboard.press('F5');await page.waitForTimeout(2500);
  const bytes=await exportFile('#export-saves',name,'.asav');return{sha256:sha(bytes),game:decodeGame(bytes)};
}
async function diagnostics(name) {
  await game.locator('.diagnostics').evaluate(e=>{e.open=true;});
  return JSON.parse((await exportFile('#export-diagnostics',name,'.json')).toString());
}
function verifyReceipt(d,variant,mode) {
  assert.deepEqual(d.receipt.engine,assembly.engineIdentities[variant]);assert.equal(d.receipt.mode,mode);
  assert.equal(d.receipt.projectId,projectId);assert.equal(d.receipt.saveId,campaignId);
  assert.equal(d.receipt.source.repository,sourceManifest.repository);
  assert.equal(d.receipt.source.generation,sourceManifest.generation);assert.equal(d.receipt.sourceGate,'BLOCKED');
  assert.equal(d.receipt.source.commit,sourceManifest.commit);assert.equal(d.receipt.source.treeSha256,sourceManifest.treeSha256);
  assert.equal(d.receipt.archiveSha256,expectedArchive);assert.equal(d.exitCode,0);assert.equal(d.error,null);
}
function trace(d,mode) {
  assert.ok(d.trace);const checked=inspectCompileTrace(new TextEncoder().encode(d.trace),d.receipt.runId,mode);
  assert.equal(checked.completeLoaderTrace,true);return checked;
}
async function quit() {
  await game.locator('#canvas').focus();await page.keyboard.press('Escape');await page.waitForTimeout(800);
  await click(256,210);await click(126,300);await click(420,312);
  await expect(game.locator('#status')).toContainText('Session ended.',{timeout:30000});
}
async function closePanel() {
  await command('workbench.action.closeActiveEditor');
  for(let n=0;n<100;n++){if(!page.frames().some(f=>f.url().startsWith(workshopUrl)))return;await page.waitForTimeout(100);}
  throw Error('Actual embedded game tab did not dispose');
}
async function launch(mode,audio=false) {
  const bound=await command('oxceModStudio.'+({play:'playEmbedded',debug:'debugEmbedded',validate:'validateEmbedded'}[mode]));
  assert.equal(bound.status,'panel-opened');assert.equal(bound.mode,mode);
  assert.equal(bound.binding,await projectBinding(sourceManifest));
  game=null;let panel;
  for(let n=0;n<600;n++) {
    for(const frame of page.frames()) {
      if(frame.url().startsWith(workshopUrl))game=frame;
      if(await frame.locator('#launch-status').count().catch(()=>0))panel=frame;
    }
    if(game&&panel&&(await panel.locator('#launch-status').innerText()).includes('Project identity verified.'))break;
    await page.waitForTimeout(100);
  }
  assert.ok(game&&panel,'Actual installed extension did not render its bound workshop');
  await expect(panel.locator('#game-workshop')).toBeVisible();
  await expect(panel.locator('#launch-status')).toContainText('Project identity verified.');
  const panelOrigin=new URL(panel.url()).origin;
  assert.match(panelOrigin,/^https:\/\/[a-z0-9]{52}\.localhost:3299$/);
  assert.equal(new URL(game.url()).origin,origin);
  await expect(game.locator('#project-name')).toHaveText('Signal Frontier');
  await expect(game.locator('#studio-status')).toBeVisible();
  await expect(game.locator('#studio-status')).toHaveText('Bound Studio launch. Edit the project in Studio, then rebuild before playing changes.');
  await expect(game.locator('#open-studio')).toBeHidden();
  const selector={play:'#prepare-stock',debug:'#prepare-debug',validate:'#prepare-validate'}[mode];
  for(const s of ['#prepare-stock','#prepare-debug','#prepare-validate'])assert.equal(await game.locator(s).isDisabled(),true);
  await game.locator('#save-id').fill(campaignId);
  await game.locator('#allow-diagnostic').check();
  for(const s of ['#prepare-stock','#prepare-debug','#prepare-validate'])assert.equal(await game.locator(s).isDisabled(),s!==selector);
  if(audio)await game.evaluate(()=>{__pcm.enabled=true;});
  return {bound,selector,panelOrigin};
}
async function prepare(mode,selector) {
  await game.locator(selector).click();await game.locator('#start-runtime').waitFor({state:'visible',timeout:120000});
  await game.locator('#start-runtime').click();
  if(mode==='validate')await expect(game.locator('#status')).toContainText('Validation complete.',{timeout:90000});
  else {await expect(game.locator('#log')).toContainText('OpenXcom started successfully!',{timeout:90000});await page.waitForTimeout(1500);}
}
async function loadExisting(){await click(220,256);await click(200,92);await page.waitForTimeout(1500);}
function sameCampaign(a,b){assert.deepEqual(a.bases,b.bases);assert.deepEqual(a.funds,b.funds);}

// R2: actual authoring in the installed extension host. The only source
// mutation comes from an ordinary focused Monaco paste/save. The independent
// page is a read-only evidence observer; the trusted host builder is the
// existing production candidate, not an in-browser generator substitute.
async function fullSnapshot() {
  return client.evaluate(async id=>{
    const {openIndexedStore}=await import('/studio/repository/indexeddb.mjs');
    const {openStoredRepository}=await import('/studio/repository/index.mjs');
    const store=await openIndexedStore();
    try {
      const snap=await(await openStoredRepository({store,projectId:id})).snapshot();
      return {...snap,files:snap.files.map(f=>{
        let encoded='';
        for(let i=0;i<f.bytes.length;i+=0x6000)encoded+=String.fromCharCode(...f.bytes.subarray(i,i+0x6000));
        return {path:f.path,sha256:f.sha256,base64:btoa(encoded)};
      })};
    }finally{store.close();}
  },projectId);
}
async function pasteSource(text) {
  await page.bringToFront();
  await command('workbench.action.focusActiveEditorGroup');
  await page.waitForFunction(()=>Boolean(document.activeElement?.closest('.monaco-editor')));
  await page.evaluate(value=>navigator.clipboard.writeText(value),text);
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Control+V');
  await page.keyboard.press('Control+S');
}
async function waitSource(expected) {
  const wanted=sha(Buffer.from(expected));
  for(let n=0;n<200;n++) {
    const current=await snapshot();
    if(current.files.find(f=>f.path===sourceFile)?.sha256===wanted)return current;
    await page.waitForTimeout(100);
  }
  throw Error('Actual editor save did not produce the expected exact source bytes');
}
async function setWorkshop(url) {
  await command('workbench.action.openSettings2',{query:'@id:oxceModStudio.workshopUrl'});
  const setting=page.locator('.setting-item-contents[data-key="oxceModStudio.workshopUrl"] input').first();
  await setting.waitFor({state:'visible',timeout:30000});
  await setting.fill(url);await setting.press('Tab');
  await expect(setting).toHaveValue(url);await page.waitForTimeout(1000);
  await command('workbench.action.closeActiveEditor');
}
async function runTrusted(script,args,name,allowed) {
  const log=fs.openSync(path.join(evidence,name+'.log'),'wx');
  const env={...process.env};delete env.GITHUB_TOKEN;delete env.GH_TOKEN;
  try {
    const code=await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,[script,...args],{env,stdio:['ignore',log,log]});
      child.once('error',reject);child.once('exit',(code,signal)=>signal?reject(Error(name+' '+signal)):resolve(code));
    });
    assert.equal(code,allowed,name+' unexpected exit; inspect preserved log');
  }finally{fs.closeSync(log);}
}
async function editAndReplay(before,baselineSave) {
  const original=await fullSnapshot();
  assert.equal(original.treeSha256,before.treeSha256);assert.equal(original.generation,0);
  const old=Buffer.from(original.files.find(f=>f.path===sourceFile).base64,'base64').toString('utf8');
  assert.equal(old.split('initialFunding: 2000').length,2);
  const changed=old.replace('initialFunding: 2000','initialFunding: 2300');
  // Reopen the actual source editor; previous workbench panel focus is not
  // assumed to remain on the source after the baseline game session.
  await page.goto(origin+'/studio/?project='+projectId+'&file='+encodeURIComponent(sourceFile));
  await page.waitForFunction(async()=>{try{return Boolean(await(await import('/studio/main.mjs')).ready);}catch{return false;}},null,{timeout:90000});
  await page.locator('.monaco-editor .view-lines').first().waitFor({state:'visible',timeout:30000});
  await pasteSource(changed);
  const edited=await waitSource(changed);
  assert.equal(edited.generation,1);assert.equal(edited.dirty,true);
  assert.equal(edited.commit,before.commit);assert.notEqual(edited.treeSha256,before.treeSha256);
  assert.deepEqual(edited.files.filter((f,i)=>f.sha256!==before.files[i].sha256).map(f=>f.path),[sourceFile]);
  await screenshot('17-actual-studio-source-edited');
  // Mandatory negative control: the actual installed command computes a new
  // binding. The OLD workshop must decline it, without loading any runtime.
  const refused=await command('oxceModStudio.playEmbedded');
  assert.equal(refused.status,'panel-opened');assert.equal(refused.binding,await projectBinding(edited));
  assert.notEqual(refused.binding,await projectBinding(sourceManifest));
  let refusedFrame,refusedPanel;
  for(let n=0;n<600;n++) {
    for(const frame of page.frames()) {
      if(frame.url().startsWith(workshopUrl))refusedFrame=frame;
      if(await frame.locator('#launch-status').count().catch(()=>0))refusedPanel=frame;
    }
    if(refusedPanel&&(await refusedPanel.locator('#launch-status').innerText()).includes('Workshop refused'))break;
    await page.waitForTimeout(100);
  }
  assert.ok(refusedFrame&&refusedPanel);
  await expect(refusedPanel.locator('#launch-status')).toContainText('Workshop refused this project or mode.');
  await expect(refusedPanel.locator('#game-workshop')).toBeHidden();
  await expect(refusedFrame.locator('#error')).toContainText('Studio launch does not match');
  for(const selector of ['#prepare-stock','#prepare-debug','#prepare-validate'])assert.equal(await refusedFrame.locator(selector).isDisabled(),true);
  await expect(refusedFrame.locator('#start-runtime')).toBeHidden();
  result.staleBuildRefusal={result:'PASS',binding:refused.binding,oldBinding:await projectBinding(sourceManifest),
    sourceUnchanged:(await snapshot()).treeSha256===edited.treeSha256};
  assert.ok(result.staleBuildRefusal.sourceUnchanged);
  await screenshot('18-stale-workshop-refused');await closePanel();
  // Read the persisted source from an independently opened page after the
  // refusal. Never construct the edited package from the expected text.
  const exported=await fullSnapshot();
  assert.equal(exported.generation,1);assert.equal(exported.dirty,true);assert.equal(exported.treeSha256,edited.treeSha256);
  assert.deepEqual(exported.files.map(f=>f.path),before.files.map(f=>f.path));
  assert.equal(sha(JSON.stringify(exported.files.map(f=>[f.path,f.sha256]))),exported.treeSha256);
  const out=path.join(output,'r2-authored'),project=path.join(out,'project');
  fs.mkdirSync(project,{recursive:true});
  for(const f of exported.files) {
    const bytes=Buffer.from(f.base64,'base64');
    assert.equal(sha(bytes),f.sha256);
    const target=path.resolve(project,f.path);
    assert.ok(target.startsWith(project+path.sep));
    fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes,{flag:'wx'});
  }
  const {files:ignored,...identity}=exported;
  const list=path.join(evidence,'edited-source-list.json'),id=path.join(evidence,'edited-snapshot-identity.json');
  fs.writeFileSync(list,JSON.stringify(exported.files.map(f=>f.path))+'\n');
  fs.writeFileSync(id,JSON.stringify(identity,null,2)+'\n');
  const editReceipt=path.join(evidence,'actual-studio-edit.json');
  fs.writeFileSync(editReceipt,JSON.stringify({before:before.treeSha256,after:edited.treeSha256,
    generation:edited.generation,editPath:sourceFile,scope:'ACTUAL_INSTALLED_CODEOSS_RAW_EDITOR_SAVE'},null,2)+'\n');
  const host=path.join(runtime,'rdte/runtime-host'),built=path.join(out,'built');
  await runTrusted(path.join(host,'build-content.mjs'),['--project-root',project,'--source-list',list,
    '--snapshot-identity',id,'--repository',before.repository,'--commit',before.commit,
    '--out',built,'--trust-project','yes'],'r2-trusted-build',3);
  assert.ok(!fs.existsSync(path.join(built,'pipeline/signal-frontier-mission-source.zip')));
  const content=path.join(built,'content');
  for(const name of ['source-snapshot.json','game-build.json'])fs.copyFileSync(path.join(content,name),path.join(evidence,'edited-'+name));
  const compare=path.join(evidence,'edit-rebuild-result.json');
  await runTrusted(process.env.STUDIO_EDIT_ORACLE,[process.env.STUDIO_BASE_CONTENT,content,editReceipt,compare],'r2-independent-rebuild-oracle',0);
  const comparison=JSON.parse(fs.readFileSync(compare,'utf8'));
  assert.equal(comparison.originalArchive,expectedArchive);
  expectedArchive=comparison.editedArchive;
  // Reuse already measured engine and workspace adapter directories from
  // the actual baseline assembly. New scope, same origin and source store;
  // never clear caches or replace a live release to get a false pass.
  const cfg=JSON.parse(fs.readFileSync(path.join(process.env.STUDIO_BASE_WORKSHOP,'package-config.json'),'utf8'));
  Object.assign(cfg,{contentDirectory:content,outputDirectory:path.join(site,'rebuilt')});
  const configPath=path.join(out,'package-config.json');
  fs.writeFileSync(configPath,JSON.stringify(cfg,null,2)+'\n');
  await runTrusted(path.join(host,'package-app.mjs'),[configPath],'r2-package',0);
  const newSite=cfg.outputDirectory;
  const newRelease=JSON.parse(fs.readFileSync(path.join(newSite,'release.json'),'utf8'));
  assert.deepEqual(newRelease.engines.map(e=>e.id).sort(),['modlab','stock']);
  const check=e=>{
    const bytes=fs.readFileSync(path.join(newSite,e.url));
    assert.equal(bytes.length,e.size);assert.equal(sha(bytes),e.sha256);return JSON.parse(bytes.toString());
  };
  sourceManifest=check(newRelease.sourceSnapshot);const newBuild=check(newRelease.gameBuild);
  assert.equal(sourceManifest.generation,1);assert.equal(sourceManifest.dirty,true);
  assert.equal(sourceManifest.treeSha256,edited.treeSha256);assert.equal(newBuild.archive.sha256,expectedArchive);
  workshopUrl=origin+'/rebuilt/';campaignId='studio-embedded-edited';
  await setWorkshop(workshopUrl);
  const validate=await launch('validate');await prepare('validate',validate.selector);
  await screenshot('19-edited-modlab-validation');
  const validated=await diagnostics('20-edited-validation');verifyReceipt(validated,'modlab','validate');
  const checked=trace(validated,'validate');await closePanel();
  const play=await launch('play',true);await prepare('play',play.selector);
  await click(220,200);await click(320,82);await click(238,344);await click(320,205);
  await page.keyboard.type('Edited Base',{delay:50});await page.keyboard.press('Enter');await page.waitForTimeout(1500);
  const actual=await save('21-edited-stock-save');
  assert.equal(actual.game.bases[0].name,'Edited Base');
  assert.equal(actual.game.bases[0].facilities.length,5);assert.equal(actual.game.bases[0].soldiers.length,4);
  assert.deepEqual(actual.game.funds,[2251980]);assert.deepEqual(actual.game.incomes,[2300000]);
  assert.deepEqual(actual.game.expenditures,[48020]);
  assert.equal(actual.game.funds[0]-baselineSave.game.funds[0],300000);
  const audio=await saveCapturedAudio(game,path.join(evidence,'22-edited-stock-audio.wav'));assert.ok(audio.nonzero);
  await screenshot('23-edited-stock-geoscape');await quit();const ended=await diagnostics('24-edited-stock-exit');verifyReceipt(ended,'stock','play');await closePanel();
  const debug=await launch('debug');await prepare('debug',debug.selector);await loadExisting();
  const debugSave=await save('25-edited-modlab-save');sameCampaign(actual.game,debugSave.game);
  await quit();const debugExit=await diagnostics('26-edited-debug-exit');verifyReceipt(debugExit,'modlab','debug');const debugTrace=trace(debugExit,'debug');await closePanel();
  // Ensure the other campaign's original save is not silently replaced.
  const preserved=await client.evaluate(async ({id,baseId})=>{
    const {openIndexedStore}=await import('/studio/repository/indexeddb.mjs');
    const {openStoredRepository}=await import('/studio/repository/index.mjs');
    const store=await openIndexedStore();
    try {
      const ws=await openStoredRepository({store,projectId:id});
      const snap=await ws.snapshot();
      const p=JSON.parse(new TextDecoder().decode(snap.files.find(f=>f.path==='modstudio.project.json').bytes));
      return (await ws.readSave(p.state.saveNamespace+'.'+baseId,'_quick_.asav')).sha256;
    }finally{store.close();}
  },{id:projectId,baseId:'studio-embedded-qa'});
  assert.equal(preserved,baselineSave.sha256);
  // Restore source via the SAME actual editor; generation remains monotone.
  // Restoring source bytes is not permission to reuse generation-zero build.
  await page.goto(origin+'/studio/?project='+projectId+'&file='+encodeURIComponent(sourceFile));
  await page.waitForFunction(async()=>{try{return Boolean(await(await import('/studio/main.mjs')).ready);}catch{return false;}},null,{timeout:90000});
  await page.locator('.monaco-editor .view-lines').first().waitFor({state:'visible',timeout:30000});
  await pasteSource(old);const rollback=await waitSource(old);
  assert.equal(rollback.generation,2);assert.equal(rollback.dirty,false);
  assert.equal(rollback.treeSha256,before.treeSha256);
  assert.deepEqual(rollback.files.map(f=>[f.path,f.sha256]),before.files.map(f=>[f.path,f.sha256]));
  await setWorkshop(origin+'/workshop/');
  await screenshot('27-original-source-restored');
  result.authoredEditRebuild='PASS';
  result.correctiveFlywheel={scope:'DISPOSABLE_PAIRED_FUNDING_TREATMENT',baselineArchive:comparison.originalArchive,
    editedArchive:expectedArchive,sourceDelta:comparison.sourceDelta,stagedDelta:comparison.stagedDelta,
    baselineFunds:baselineSave.game.funds,editedFunds:actual.game.funds,editGeneration:1,
    rollbackGeneration:2,exactSourceRestored:true,baselineSavePreserved:true,
    actualInstalledEditor:true,staleBuildRefusal:result.staleBuildRefusal,validationTrace:checked,
    debugTrace,editedStockSaveSha256:actual.sha256,editedModLabSaveSha256:debugSave.sha256,
    humanAcceptance:'NOT_RUN',productionEconomyChange:false,automatedBuildService:'NOT_RUN',restoredSourceRebuild:'NOT_RUN'};
  await verifyRollbackReplay(before,baselineSave,rollback);
}

// R3: distinguish matching launch binding from matching build generation.
// Source restoration is real; no mutation of native saves or security rules.
async function verifyRollbackReplay(before,baselineSave,rollback) {
  const baselineSite=path.join(site,'workshop');
  const release0=JSON.parse(fs.readFileSync(path.join(baselineSite,'release.json'),'utf8'));
  const check=(root,e)=>{
    const bytes=fs.readFileSync(path.join(root,e.url));
    assert.equal(bytes.length,e.size);assert.equal(sha(bytes),e.sha256);
    return JSON.parse(bytes.toString());
  };
  sourceManifest=check(baselineSite,release0.sourceSnapshot);
  const oldBuild=check(baselineSite,release0.gameBuild);
  assert.equal(oldBuild.source.generation,0);
  assert.equal(rollback.generation,2);
  assert.equal(sourceManifest.treeSha256,rollback.treeSha256);
  assert.equal(await projectBinding(sourceManifest),await projectBinding(rollback));
  expectedArchive=oldBuild.archive.sha256;
  workshopUrl=origin+'/workshop/';campaignId='studio-embedded-qa';
  // R5: content binding still matches, but startup must refuse before
  // a positive parent acknowledgement. No engine preparation is needed.
  const stale=await command('oxceModStudio.playEmbedded');
  assert.equal(stale.status,'panel-opened');
  assert.equal(stale.binding,await projectBinding(rollback));
  assert.equal(stale.binding,await projectBinding(sourceManifest));
  let refusedFrame,refusedPanel;
  for(let n=0;n<600;n++) {
    for(const frame of page.frames()) {
      if(frame.url().startsWith(workshopUrl))refusedFrame=frame;
      if(await frame.locator('#launch-status').count().catch(()=>0))refusedPanel=frame;
    }
    if(refusedPanel&&(await refusedPanel.locator('#launch-status').innerText()).includes('Workshop refused'))break;
    await page.waitForTimeout(100);
  }
  assert.ok(refusedFrame&&refusedPanel);
  await expect(refusedPanel.locator('#launch-status')).toContainText('Workshop refused this project or mode.');
  await expect(refusedPanel.locator('#game-workshop')).toBeHidden();
  await expect(refusedFrame.locator('#error')).toContainText('Source bytes match, but the saved working-copy generation differs.');
  await expect(refusedFrame.locator('#error')).toContainText('Build generation: 0; saved generation: 2');
  for(const selector of ['#prepare-stock','#prepare-debug','#prepare-validate'])assert.equal(await refusedFrame.locator(selector).isDisabled(),true);
  await expect(refusedFrame.locator('#start-runtime')).toBeHidden();
  await expect(refusedFrame.locator('#export-diagnostics')).toBeDisabled();
  const afterRefusal=await snapshot();
  assert.equal(afterRefusal.generation,2);assert.equal(afterRefusal.treeSha256,before.treeSha256);
  await screenshot('29-restored-tree-stale-generation-refused');await closePanel();
  // Standalone recovery is deliberately not gated by a bound launch.
  // Read the original save through the actual public recovery control.
  const recovery=await context.newPage();await recovery.goto(workshopUrl);
  await expect(recovery.locator('#project-name')).toHaveText('Signal Frontier',{timeout:120000});
  await recovery.locator('#save-id').fill(campaignId);
  const downloadWait=recovery.waitForEvent('download');
  await recovery.locator('#export-saves').click();
  const download=await downloadWait;
  assert.equal(download.suggestedFilename(),'_quick_.asav');
  const savePath=path.join(evidence,'28-rollback-refused-old-save.asav');
  await download.saveAs(savePath);
  assert.equal(sha(fs.readFileSync(savePath)),baselineSave.sha256);
  await recovery.locator('#allow-diagnostic').check();
  await recovery.locator('#prepare-stock').click();
  await expect(recovery.locator('#error')).toContainText('Build generation: 0; saved generation: 2');
  await expect(recovery.locator('#start-runtime')).toBeHidden();
  await expect(recovery.locator('#status')).toHaveText('Rebuild required. No new game session was started.');
  await recovery.screenshot({path:path.join(evidence,'29b-standalone-recovery.png'),fullPage:true});
  await recovery.close();
  // Export actual persisted generation2 and rebuild. Same artifact bytes
  // are expected; a new generation-bound receipt is still mandatory.
  const exported=await fullSnapshot();
  assert.equal(exported.generation,2);assert.equal(exported.dirty,false);
  assert.deepEqual(exported.files.map(f=>[f.path,f.sha256]),before.files.map(f=>[f.path,f.sha256]));
  assert.equal(sha(JSON.stringify(exported.files.map(f=>[f.path,f.sha256]))),exported.treeSha256);
  const out=path.join(output,'r3-restored'),project=path.join(out,'project');
  fs.mkdirSync(project,{recursive:true});
  for(const f of exported.files) {
    const bytes=Buffer.from(f.base64,'base64');assert.equal(sha(bytes),f.sha256);
    const target=path.resolve(project,f.path);assert.ok(target.startsWith(project+path.sep));
    fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes,{flag:'wx'});
  }
  const {files:ignored,...identity}=exported;
  const list=path.join(evidence,'restored-source-list.json'),id=path.join(evidence,'restored-snapshot-identity.json');
  fs.writeFileSync(list,JSON.stringify(exported.files.map(f=>f.path))+'\n');
  fs.writeFileSync(id,JSON.stringify(identity,null,2)+'\n');
  const host=path.join(runtime,'rdte/runtime-host'),built=path.join(out,'built');
  await runTrusted(path.join(host,'build-content.mjs'),['--project-root',project,'--source-list',list,
    '--snapshot-identity',id,'--repository',before.repository,'--commit',before.commit,
    '--out',built,'--trust-project','yes'],'r3-restored-build',3);
  assert.ok(!fs.existsSync(path.join(built,'pipeline/signal-frontier-mission-source.zip')));
  const content=path.join(built,'content');
  for(const name of ['source-snapshot.json','game-build.json'])fs.copyFileSync(path.join(content,name),path.join(evidence,'restored-'+name));
  const read=(root,n)=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
  const a=read(process.env.STUDIO_BASE_CONTENT,'source-snapshot.json'),b=read(content,'source-snapshot.json');
  const ab=read(process.env.STUDIO_BASE_CONTENT,'game-build.json'),bb=read(content,'game-build.json');
  assert.equal(b.generation,2);assert.equal(b.dirty,false);assert.equal(a.treeSha256,b.treeSha256);
  assert.deepEqual(a.files,b.files);assert.deepEqual(ab.files,bb.files);
  assert.equal(ab.contentTreeSha256,bb.contentTreeSha256);
  assert.equal(ab.archive.sha256,bb.archive.sha256);
  assert.equal(bb.source.generation,2);
  for(const [manifest,root] of [[a,process.env.STUDIO_BASE_CONTENT],[b,content],[ab,process.env.STUDIO_BASE_CONTENT],[bb,content]]) {
    for(const entry of manifest.files) {
      const bytes=fs.readFileSync(path.join(root,entry.url));
      assert.equal(bytes.length,entry.size);assert.equal(sha(bytes),entry.sha256);
    }
  }
  const cfg=JSON.parse(fs.readFileSync(path.join(process.env.STUDIO_BASE_WORKSHOP,'package-config.json'),'utf8'));
  Object.assign(cfg,{contentDirectory:content,outputDirectory:path.join(site,'restored')});
  const configPath=path.join(out,'package-config.json');fs.writeFileSync(configPath,JSON.stringify(cfg,null,2)+'\n');
  await runTrusted(path.join(host,'package-app.mjs'),[configPath],'r3-restored-package',0);
  const release=JSON.parse(fs.readFileSync(path.join(cfg.outputDirectory,'release.json'),'utf8'));
  sourceManifest=check(cfg.outputDirectory,release.sourceSnapshot);
  const freshBuild=check(cfg.outputDirectory,release.gameBuild);
  assert.equal(sourceManifest.generation,2);assert.equal(freshBuild.source.generation,2);
  assert.equal(freshBuild.archive.sha256,expectedArchive);
  workshopUrl=origin+'/restored/';
  await setWorkshop(workshopUrl);
  const validate=await launch('validate');
  assert.equal(sha(await exportFile('#export-saves','30-rollback-before-validation','.asav')),baselineSave.sha256);
  await prepare('validate',validate.selector);
  const d=await diagnostics('31-restored-generation-validation');verifyReceipt(d,'modlab','validate');
  const validated=trace(d,'validate');
  assert.equal(sha(await exportFile('#export-saves','32-rollback-after-validation','.asav')),baselineSave.sha256);
  await screenshot('33-restored-generation-validated');await closePanel();
  const play=await launch('play');await prepare('play',play.selector);await loadExisting();
  const replay=await save('34-restored-generation-stock-save');sameCampaign(baselineSave.game,replay.game);
  assert.deepEqual(replay.game.funds,[1951980]);assert.deepEqual(replay.game.incomes,[2000000]);
  assert.deepEqual(replay.game.expenditures,[48020]);
  await screenshot('35-restored-generation-stock-replay');await quit();const ended=await diagnostics('36-restored-generation-stock-exit');verifyReceipt(ended,'stock','play');await closePanel();
  const final=await snapshot();assert.equal(final.generation,2);assert.equal(final.treeSha256,before.treeSha256);assert.equal(final.dirty,false);
  result.correctiveFlywheel.restoredSourceRebuild='PASS';
  result.rollbackReplay={result:'PASS',generationZeroBuildRefused:true,matchingTreeBinding:true,
    refusalStage:'BOUND_STARTUP_BEFORE_ACK',standaloneSaveRecovery:true,standalonePreparationRefused:true,noRuntimeStarted:true,restoredGeneration:2,
    identicalArchiveSha256:expectedArchive,allSourceAndStagedHashesEqual:true,validated,
    originalCampaignPreservedBeforeReplay:true,replayFunds:replay.game.funds,replaySaveSha256:replay.sha256,
    automatedBuildService:'NOT_RUN',humanAcceptance:'NOT_RUN'};
}

async function main() {
  ({installAudioCapture,saveCapturedAudio}=await import(pathToFileURL(path.join(runtime,'rdte/runtime-host/test/audio-capture.mjs'))));
  ({inspectCompileTrace}=await import(pathToFileURL(path.join(runtime,'rdte/runtime-host/runtime-host.mjs'))));
  ({projectBinding}=await import(pathToFileURL(path.join(runtime,'rdte/runtime-host/studio-launch-contract.mjs'))));
  await serve(site,3298,true);await serve(path.join(output,'webview'),3299);
  browser=await chromium.launch({executablePath:process.env.STUDIO_CHROMIUM,headless:true,
    args:['--host-resolver-rules=MAP *.localhost 127.0.0.1','--ignore-certificate-errors-spki-list='+tlsPin]});
  context=await browser.newContext({viewport:{width:1600,height:1100},acceptDownloads:true});
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(['http:','https:'].includes(u.protocol)&&u.hostname!=='localhost'&&!u.hostname.endsWith('.localhost')) {
      blockedRequests.push(u.origin+u.pathname);return route.abort();
    }return route.continue();
  });
  // The actual workshop imports and verifies all published source bytes. No
  // two-file fixture or direct edit is substituted for the launch identity.
  client=await context.newPage();await client.goto(workshopUrl);
  await expect(client.locator('#project-name')).toHaveText('Signal Frontier',{timeout:120000});
  await expect(client.locator('#studio-status')).toBeVisible();
  await expect(client.locator('#studio-status')).toHaveText('This release does not include a standalone Studio app.');
  await expect(client.locator('#open-studio')).toBeHidden();
  await client.screenshot({path:path.join(evidence,'00-standalone-context.png'),fullPage:true});
  const before=await snapshot();assert.equal(before.files.length,64);
  assert.equal(assembly.sourceFiles,64);assert.equal(sourceManifest.commit,assembly.sourceCommit);
  assert.equal(before.repository,sourceManifest.repository);assert.equal(before.commit,sourceManifest.commit);
  assert.equal(before.treeSha256,sourceManifest.treeSha256);
  assert.deepEqual(before.files.map(f=>[f.path,f.sha256]),sourceManifest.files.map(f=>[f.path,f.sha256]));
  page=await context.newPage();await installAudioCapture(page);
  page.on('console',m=>logs.push(m.type()+': '+m.text()));page.on('pageerror',e=>pageErrors.push(String(e)));
  await page.goto(origin+'/studio/?project='+projectId+'&file='+encodeURIComponent(sourceFile));
  await page.waitForFunction(async()=>{try{return Boolean(await(await import('/studio/main.mjs')).ready);}catch{return false;}},null,{timeout:90000});
  await page.locator('.monaco-editor .view-lines').first().waitFor({state:'visible',timeout:30000});
  // Configure the public application-scoped setting through the real Settings
  // editor. The actual launch command will reject a missing user-level value.
  await command('workbench.action.openSettings2',{query:'@id:oxceModStudio.workshopUrl'});
  const setting=page.locator('.setting-item-contents[data-key="oxceModStudio.workshopUrl"] input').first();
  await setting.waitFor({state:'visible',timeout:30000});await setting.fill(workshopUrl);await setting.press('Tab');
  await expect(setting).toHaveValue(workshopUrl);await page.waitForTimeout(1000);
  await screenshot('00-trusted-user-workshop-setting');await command('workbench.action.closeActiveEditor');

  const play=await launch('play',true);await prepare('play',play.selector);await screenshot('01-codeoss-stock-menu');
  await click(220,200);await click(320,82);await click(238,344);await click(320,205);
  await page.keyboard.type('Studio Base',{delay:50});await page.keyboard.press('Enter');await page.waitForTimeout(1500);
  const stock=await save('02-stock-save');assert.equal(stock.game.bases[0].name,'Studio Base');
  assert.equal(stock.game.bases[0].facilities.length,5);assert.equal(stock.game.bases[0].soldiers.length,4);
  assert.deepEqual(stock.game.funds,[1951980]);
  const stockAudio=await saveCapturedAudio(game,path.join(evidence,'03-stock-audio.wav'));assert.ok(stockAudio.nonzero);
  await screenshot('04-codeoss-stock-geoscape');await quit();const stockExit=await diagnostics('05-stock-exit');verifyReceipt(stockExit,'stock','play');
  result.runs.push({mode:'play',binding:play.bound.binding,panelOrigin:play.panelOrigin,saveSha256:stock.sha256,audio:stockAudio,naturalExit:0});
  await closePanel();

  const debug=await launch('debug',true);
  assert.equal(sha(await exportFile('#export-saves','06-stock-persisted','.asav')),stock.sha256);
  await prepare('debug',debug.selector);await loadExisting();await screenshot('07-codeoss-modlab-geoscape');
  const debugSave=await save('08-modlab-save');sameCampaign(stock.game,debugSave.game);
  const debugAudio=await saveCapturedAudio(game,path.join(evidence,'09-modlab-audio.wav'));assert.ok(debugAudio.nonzero);
  await quit();const debugExit=await diagnostics('10-debug-exit');verifyReceipt(debugExit,'modlab','debug');
  result.runs.push({mode:'debug',binding:debug.bound.binding,panelOrigin:debug.panelOrigin,saveSha256:debugSave.sha256,
    trace:trace(debugExit,'debug'),audio:debugAudio,naturalExit:0});await closePanel();

  const validate=await launch('validate');await prepare('validate',validate.selector);await screenshot('11-codeoss-validation');
  const validation=await diagnostics('12-validation');verifyReceipt(validation,'modlab','validate');
  assert.equal(sha(await exportFile('#export-saves','13-unchanged-validation-save','.asav')),debugSave.sha256);
  result.runs.push({mode:'validate',binding:validate.bound.binding,panelOrigin:validate.panelOrigin,trace:trace(validation,'validate'),saveUnchanged:true,naturalExit:0});
  await closePanel();

  const restore=await launch('play');await prepare('play',restore.selector);await loadExisting();await screenshot('14-codeoss-stock-restore');
  const restored=await save('15-stock-restored-save');sameCampaign(debugSave.game,restored.game);
  await quit();const restoredExit=await diagnostics('16-stock-restored-exit');verifyReceipt(restoredExit,'stock','play');
  result.runs.push({mode:'stock-restore',saveSha256:restored.sha256,naturalExit:0});await closePanel();
  const after=await snapshot();assert.equal(after.treeSha256,before.treeSha256);assert.equal(after.generation,before.generation);
  await editAndReplay(before,restored);
  assert.deepEqual(pageErrors,[]);
  Object.assign(result,{result:'PASS',sourceFiles:64,sourceCommit:sourceManifest.commit,sourceTreeSha256:before.treeSha256,
    baselineSourceUnchanged:true,sourceRestoredAfterAuthoredEdit:true,sameCampaign:true,actualInstalledExtensionCommands:true,actualCodeOssNestedGameFrame:true,
    standaloneAndAcknowledgedEmbeddedStudioContext:'PASS',
    unmodifiedWebviewOriginValidation:true,sharedMainOrigin:origin,codeOssCommit:assembly.codeOssCommit,
    sharedHostAdapterCommit:assembly.sharedHostAdapterCommit,sharedHostAdapterSha256:assembly.sharedHostAdapterSha256,
    studioVsixSha256:assembly.studioVsixSha256,browserVersion:browser.version(),tlsCertificateSha256:sha(cert),
    tlsScope:'disposable test certificate SPKI only; no production endpoint or CSP change'});
}
const timeout=setTimeout(()=>{console.error('Embedded Code OSS qualification timed out');process.exit(1);},1320000);
main().catch(async error=>{
  result.error=String(error);process.exitCode=1;
  if(page&&!page.isClosed()) {
    await screenshot('first-failure').catch(()=>{});
    result.frames=page.frames().map(f=>f.url());
    if(game)result.visibleRuntimeError=await game.locator('#error').textContent().catch(()=>null);
  }
}).finally(async()=>{
  clearTimeout(timeout);result.pageErrors=pageErrors;result.blockedRequests=blockedRequests;
  fs.writeFileSync(path.join(evidence,'embedded-host-receipt.json'),JSON.stringify(result,null,2)+'\n');
  fs.writeFileSync(path.join(evidence,'browser.log'),logs.join('\n')+'\n');
  if(browser)await browser.close();for(const server of servers)server.close();
});
