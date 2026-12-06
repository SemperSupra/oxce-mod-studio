/* Actual installed Code OSS extension -> bound workshop -> compiled engines. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const {createHash, createPublicKey} = require('node:crypto');
const {createRequire} = require('node:module');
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
const sourceManifest = JSON.parse(fs.readFileSync(path.join(workshop,release.sourceSnapshot.url),'utf8'));
const projectId = sourceManifest.projectId;
const sourceFile = 'user/mods/signal-frontier/Ruleset/10-core.rul';
const origin = 'https://localhost:3298', workshopUrl = origin+'/workshop/';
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
  assert.equal(d.receipt.projectId,projectId);assert.equal(d.receipt.saveId,'studio-embedded-qa');
  assert.equal(d.receipt.source.repository,sourceManifest.repository);
  assert.equal(d.receipt.source.generation,sourceManifest.generation);assert.equal(d.receipt.sourceGate,'BLOCKED');
  assert.equal(d.receipt.source.commit,sourceManifest.commit);assert.equal(d.receipt.source.treeSha256,sourceManifest.treeSha256);
  assert.equal(d.receipt.archiveSha256,assembly.gameArchiveSha256);assert.equal(d.exitCode,0);assert.equal(d.error,null);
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
  await game.locator('#save-id').fill('studio-embedded-qa');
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

async function main() {
  ({installAudioCapture,saveCapturedAudio}=await import(pathToFileURL(path.join(runtime,'rdte/runtime-host/test/audio-capture.mjs'))));
  ({inspectCompileTrace}=await import(pathToFileURL(path.join(runtime,'rdte/runtime-host/runtime-host.mjs'))));
  ({projectBinding}=await import(pathToFileURL(path.join(runtime,'rdte/runtime-host/studio-launch-contract.mjs'))));
  await serve(site,3298,true);await serve(path.join(output,'webview'),3299);
  browser=await chromium.launch({executablePath:process.env.STUDIO_CHROMIUM,headless:true,
    args:['--host-resolver-rules=MAP *.localhost 127.0.0.1','--ignore-certificate-errors-spki-list='+tlsPin]});
  context=await browser.newContext({viewport:{width:1600,height:1100},acceptDownloads:true});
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
  const before=await snapshot();assert.equal(before.files.length,63);
  assert.equal(assembly.sourceFiles,63);assert.equal(sourceManifest.commit,assembly.sourceCommit);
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
  assert.deepEqual(pageErrors,[]);
  Object.assign(result,{result:'PASS',sourceFiles:63,sourceCommit:sourceManifest.commit,sourceTreeSha256:sourceManifest.treeSha256,
    sourceUnchanged:true,sameCampaign:true,actualInstalledExtensionCommands:true,actualCodeOssNestedGameFrame:true,
    standaloneAndAcknowledgedEmbeddedStudioContext:'PASS',
    unmodifiedWebviewOriginValidation:true,sharedMainOrigin:origin,codeOssCommit:assembly.codeOssCommit,
    sharedHostAdapterCommit:assembly.sharedHostAdapterCommit,sharedHostAdapterSha256:assembly.sharedHostAdapterSha256,
    studioVsixSha256:assembly.studioVsixSha256,browserVersion:browser.version(),tlsCertificateSha256:sha(cert),
    tlsScope:'disposable test certificate SPKI only; no production endpoint or CSP change'});
}
const timeout=setTimeout(()=>{console.error('Embedded Code OSS qualification timed out');process.exit(1);},540000);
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
