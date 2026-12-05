const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {createHash} = require('node:crypto');
const {createRequire} = require('node:module');
const source = path.resolve(process.env.STUDIO_SOURCE);
const requireStudio = createRequire(path.join(source,'rdte/studio-workspace/packages/weapon-editor/package.json'));
const {chromium} = requireStudio('playwright');
const output = path.resolve(process.env.STUDIO_HOST_OUTPUT);
const evidence = path.join(output,'evidence'); fs.mkdirSync(evidence,{recursive:true});
const original = fs.readFileSync(process.env.STUDIO_FIXTURE,'utf8');
const descriptor = fs.readFileSync(process.env.STUDIO_PROJECT,'utf8');
const projectId = 'signal-frontier-host-qa';
const sourceFile = 'user/mods/signal-frontier/Ruleset/10-core.rul';
const sha = value => createHash('sha256').update(value).digest('hex');
const servers = [];
function serve(root,port,main=false) {
  const server=http.createServer((request,response)=>{
    const url=new URL(request.url,'http://localhost');
    if(main && url.pathname==='/studio/host-config.json') {
      response.setHeader('Content-Type','application/json');
      response.end(JSON.stringify({webviewEndpoint:'http://{{uuid}}.localhost:3299/'}));return;
    }
    if(main && url.pathname==='/') {response.setHeader('Content-Type','text/html');response.end('<!doctype html><title>Repository client</title><p>Repository persistence qualification client</p>');return;}
    const name=decodeURIComponent(url.pathname).replace(/^\//,'')+(url.pathname.endsWith('/')?'index.html':'');
    const file=path.resolve(root,name);
    if(!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()){response.writeHead(404);response.end('Not found');return;}
    const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf'};
    response.setHeader('Content-Type',mime[path.extname(file)]??'application/octet-stream');
    response.setHeader('Cache-Control','no-store');
    response.setHeader('Cross-Origin-Resource-Policy','cross-origin');
    fs.createReadStream(file).pipe(response);
  });
  servers.push(server);return new Promise(resolve=>server.listen(port,'0.0.0.0',resolve));
}
let browser, page;
const logs=[], external=[];
async function state(client) {
  return client.evaluate(async id=>{
    const {openIndexedStore}=await import('/studio/repository/indexeddb.mjs');
    const {openStoredRepository}=await import('/studio/repository/index.mjs');
    const store=await openIndexedStore();
    try {const w=await openStoredRepository({store,projectId:id});const snapshot=await w.snapshot();return {...snapshot,files:snapshot.files.map(({bytes,...file})=>file)};}finally{store.close();}
  },projectId);
}
async function content(client) {
  return client.evaluate(async({id,name})=>{
    const {openIndexedStore}=await import('/studio/repository/indexeddb.mjs');
    const {openStoredRepository}=await import('/studio/repository/index.mjs');
    const store=await openIndexedStore();
    try{return new TextDecoder().decode(await (await openStoredRepository({store,projectId:id})).readFile(name));}finally{store.close();}
  },{id:projectId,name:sourceFile});
}
async function waitContent(client,expected) {
  for(let n=0;n<200;n++) {if(await content(client)===expected)return;await new Promise(r=>setTimeout(r,100));}
  throw new Error('Shared source readback differs after actual editor save');
}
async function profileSettings() {
  return page.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('vscode-web-db');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    try {return await new Promise((resolve,reject)=>{
      const tx=db.transaction('vscode-userdata-store','readonly'),store=tx.objectStore('vscode-userdata-store');
      const keys=store.getAllKeys(),values=store.getAll();
      tx.oncomplete=()=>resolve(keys.result.flatMap((key,index)=>{
        if(!String(key).endsWith('/settings.json'))return [];
        const value=values.result[index];
        const text=new TextDecoder().decode(value instanceof Uint8Array?value:new Uint8Array(value));
        try{return [{path:String(key),settings:JSON.parse(text)}];}catch{return [];}
      }));
      tx.onerror=()=>reject(tx.error);
    });}finally{db.close();}
  });
}
async function command(name,...args) {
  return page.evaluate(async({name,args})=>{const host=await import('/studio/main.mjs');await host.ready;return host.workbenchCommands.executeCommand(name,...args);},{name,args});
}
async function editorReplace(text,{modal=false}={}) {
  if(modal) {
    const dialog=page.getByRole('dialog',{name:/settings\.json/});
    await dialog.waitFor({state:'visible'});
    // Code OSS's modal header click focuses that modal's own editor group.
    // Never redirect this edit to the underlying source editor group.
    await dialog.locator('.modal-editor-title').click();
    await page.waitForFunction(()=>{
      const editor=document.activeElement?.closest('.monaco-editor');
      const dialog=editor?.closest('.modal-editor-part[role="dialog"]');
      return Boolean(dialog?.querySelector('.modal-editor-title')?.textContent?.includes('settings.json'));
    });
  } else {
    await command('workbench.action.focusActiveEditorGroup');
    // Native EditContext has no textarea; use the actual focused editor.
    await page.waitForFunction(()=>Boolean(document.activeElement?.closest('.monaco-editor')));
  }
  // Multiline source replacement is a paste operation. Synthetic insertText
  // takes Monaco's typing path and adds indentation to each line of YAML.
  // Use the browser clipboard and actual paste/save shortcuts; persisted bytes
  // are still independently checked by waitContent().
  await page.evaluate(value=>navigator.clipboard.writeText(value),text);
  await page.keyboard.press('Control+A');await page.keyboard.press('Control+V');await page.keyboard.press('Control+S');
}
async function collectWorkbenchLogs() {
  if(!page)return;
  const entries=await page.evaluate(async()=>{
    if(!(await indexedDB.databases()).some(db=>db.name==='vscode-web-db'))return [];
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('vscode-web-db');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    try {
      if(!db.objectStoreNames.contains('vscode-logs-store'))return [];
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('vscode-logs-store','readonly'),store=tx.objectStore('vscode-logs-store');
        const keys=store.getAllKeys(),values=store.getAll();
        tx.oncomplete=()=>resolve(keys.result.map((key,index)=>{
          const value=values.result[index];
          const text=value instanceof Uint8Array?new TextDecoder().decode(value):value instanceof ArrayBuffer?new TextDecoder().decode(new Uint8Array(value)):String(value);
          return {key,text:text.slice(-262144)};
        }));
        tx.onerror=()=>reject(tx.error);
      });
    } finally {db.close();}
  });
  fs.writeFileSync(path.join(evidence,'workbench-logs.json'),JSON.stringify(entries,null,2)+'\n');
}
async function main() {
  await serve(path.join(output,'site'),3298,true);await serve(path.join(output,'webview'),3299);
  browser=await chromium.launch({executablePath:process.env.STUDIO_CHROMIUM,headless:true,
    args:['--host-resolver-rules=MAP *.localhost 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1440,height:960}});
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:'http://localhost:3298'});
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(['http:','https:'].includes(u.protocol) && u.hostname!=='localhost' && !u.hostname.endsWith('.localhost')) {
      external.push(u.origin+u.pathname);return route.abort();
    }
    return route.continue();
  });
  const client=await context.newPage();await client.goto('http://localhost:3298/');
  await client.evaluate(async input=>{
    const {openIndexedStore}=await import('/studio/repository/indexeddb.mjs');
    const {openRepository}=await import('/studio/repository/index.mjs');
    const store=await openIndexedStore();
    try {await openRepository({store,projectId:input.projectId,repository:'https://github.com/SemperSupra/oxce-mod-studio',
      commit:'af3f9ec846c5745f756ae6041ba5977e4116411d',origin:'explicit-public-source-fixture',
      files:[{path:input.sourceFile,bytes:new TextEncoder().encode(input.original)},
        {path:'modstudio.project.json',bytes:new TextEncoder().encode(input.descriptor)}]});}finally{store.close();}
  },{projectId,sourceFile,original,descriptor});
  const before=await state(client);
  page=await context.newPage();page.on('console',message=>logs.push(message.type()+': '+message.text()));page.on('pageerror',error=>logs.push('pageerror: '+(error.stack??String(error))));
  await page.goto('http://localhost:3298/studio/?project='+projectId+'&file='+encodeURIComponent(sourceFile));
  await page.waitForFunction(async()=>{try{return Boolean(await (await import('/studio/main.mjs')).ready);}catch{return false;}},null,{timeout:90000});
  await page.locator('.monaco-editor .view-lines').first().waitFor({state:'visible',timeout:30000});
  await command('oxceModStudio.openWeaponEditor');
  let input, frame;
  for(let n=0;n<300;n++) {
    for(const f of page.frames()) {const candidate=f.locator('input[data-field="accuracySnap"]');if(await candidate.count()){input=candidate;frame=f;break;}}
    if(input)break;await new Promise(r=>setTimeout(r,100));
  }
  if(!input)throw new Error('Bundled Studio inspector did not render in the actual Code OSS host');
  if(await input.inputValue()!=='50')throw new Error('Unexpected public fixture scalar');
  const webviewOrigin=new URL(frame.url()).origin;
  if(webviewOrigin===new URL(page.url()).origin || !/http:\/\/[a-z0-9]{52}\.localhost:3299/.test(webviewOrigin))throw new Error('Webview origin isolation differs');
  await input.fill('55');await input.press('Tab');
  await frame.locator('#status').filter({hasText:'Applied to authoritative'}).waitFor();
  await command('workbench.action.files.saveAll');
  const edited=original.replace('accuracySnap: 50','accuracySnap: 55');
  await waitContent(client,edited);
  const after=await state(client);
  if(after.treeSha256===before.treeSha256 || after.generation<=before.generation)throw new Error('Editor save did not invalidate the frozen source version');
  await page.screenshot({path:path.join(evidence,'shared-source-edited.png'),animations:'disabled'});
  await page.reload();
  await page.waitForFunction(async()=>{try{return Boolean(await (await import('/studio/main.mjs')).ready);}catch{return false;}},null,{timeout:90000});
  await page.locator('.monaco-editor .view-lines').first().waitFor({state:'visible',timeout:30000});
  await command('oxceModStudio.openWeaponEditor');
  let persisted;
  for(let n=0;n<200;n++){for(const f of page.frames()){const c=f.locator('input[data-field="accuracySnap"]');if(await c.count()){persisted=c;break;}}if(persisted)break;await new Promise(r=>setTimeout(r,100));}
  if(!persisted || await persisted.inputValue()!=='55')throw new Error('Saved edit did not survive host reload');
  await page.screenshot({path:path.join(evidence,'stored-project-reopened.png'),animations:'disabled'});
  await command('workbench.action.focusFirstEditorGroup');
  const invalid=edited.replace('initialFunding: 2000','initialFunding: [2000, }');
  await editorReplace(invalid);await waitContent(client,invalid);
  await command('workbench.actions.view.problems');
  const panel=page.locator('.markers-panel');await panel.waitFor();
  for(let n=0;n<300;n++){if((await panel.innerText()).includes('YAML'))break;await new Promise(r=>setTimeout(r,100));}
  const problems=await panel.innerText();
  if(!problems.includes('10-core.rul') || !problems.includes('YAML') || !/Ln\s+5/.test(problems))throw new Error('Real YAML diagnostics did not appear at the source path and line');
  fs.writeFileSync(path.join(evidence,'yaml-problems.txt'),problems+'\n');
  await page.screenshot({path:path.join(evidence,'codeoss-yaml-problems.png'),animations:'disabled'});
  const configured=(await profileSettings()).find(entry=>entry.settings['redhat.telemetry.enabled']===false && entry.settings['telemetry.telemetryLevel']==='off');
  if(!configured)throw new Error('First-use telemetry opt-out was not stored in the actual user profile');
  if(await page.getByText('Help Red Hat improve its extensions',{exact:false}).count())throw new Error('Telemetry consent toast appeared despite the explicit profile opt-out');
  await command('workbench.action.focusFirstEditorGroup');await editorReplace(original);await waitContent(client,original);
  const restored=await state(client);
  if(restored.treeSha256!==before.treeSha256)throw new Error('Exact source restoration failed');
  for(let n=0;n<200;n++){if(!(await panel.innerText()).includes('10-core.rul'))break;await new Promise(r=>setTimeout(r,100));}
  if((await panel.innerText()).includes('10-core.rul'))throw new Error('YAML diagnostics did not clear after exact source restoration');
  // Change a user preference through the actual editor, then prove startup does
  // not reapply the initial profile template over an existing user's settings.
  await command('workbench.action.openSettingsJson');
  await page.getByRole('dialog',{name:/settings\.json/}).waitFor({state:'visible'});
  const customized={...configured.settings,'editor.fontSize':16};
  await editorReplace(JSON.stringify(customized,null,2)+'\n',{modal:true});
  let customSaved=false;
  for(let n=0;n<200;n++){if((await profileSettings()).some(entry=>entry.path===configured.path && entry.settings['editor.fontSize']===16)){customSaved=true;break;}await new Promise(r=>setTimeout(r,100));}
  if(!customSaved)throw new Error('Actual user profile edit did not save');
  await page.reload();
  await page.waitForFunction(async()=>{try{return Boolean(await (await import('/studio/main.mjs')).ready);}catch{return false;}},null,{timeout:90000});
  await page.locator('.monaco-editor .view-lines').first().waitFor({state:'visible',timeout:30000});
  if(!(await profileSettings()).some(entry=>entry.path===configured.path && entry.settings['editor.fontSize']===16))throw new Error('Startup replaced an existing user profile preference');
  await page.screenshot({path:path.join(evidence,'existing-profile-preserved.png'),animations:'disabled'});
  fs.writeFileSync(path.join(evidence,'host-receipt.json'),JSON.stringify({schema:1,status:'pass',scope:'ACTUAL_MIT_CODE_OSS_HOST_SHARED_INDEXEDDB',
    codeOssCommit:'661626d0e72f97806550790a98fb87116c9db825',browserVersion:browser.version(),
    originalSha256:sha(original),editedSha256:sha(edited),restoredSha256:sha(await content(client)),
    sharedDatabase:true,actualInspectorEdit:true,saveObservedByIndependentPage:true,persistentReload:true,
    sourceHashChanged:true,sourceGenerationChanged:true,actualYamlProblems:true,yamlDiagnosticsCleared:true,exactRestoration:true,
    firstUseStoredTelemetryOptOut:true,telemetryConsentToastAbsent:true,existingProfilePreferencePreserved:true,
    webviewOrigin,unmodifiedWebviewOriginValidation:true,externalRequestsBlocked:external,
    liveCanonicalPrivateGit:'NOT_RUN',engineBuildAfterEdit:'NOT_RUN',engineExecution:'NOT_RUN',humanAcceptance:'NOT_RUN'},null,2)+'\n');
  console.log('CODE_OSS_SHARED_PROJECT_HOST_PASS');
}
const timeout=setTimeout(()=>{console.error('Code OSS host test timed out');process.exit(1);},240000);
main().then(async()=>{clearTimeout(timeout);await collectWorkbenchLogs();fs.writeFileSync(path.join(evidence,'browser.log'),logs.join('\n'));await browser.close();for(const s of servers)s.close();}).catch(async error=>{
  clearTimeout(timeout);console.error(error);fs.writeFileSync(path.join(evidence,'failure.txt'),String(error)+'\n');fs.writeFileSync(path.join(evidence,'browser.log'),logs.join('\n'));
  await collectWorkbenchLogs().catch(logError=>console.error('Cannot collect workbench logs: '+String(logError)));
  if(page)await page.screenshot({path:path.join(evidence,'failure.png')}).catch(()=>{});
  if(browser)await browser.close();for(const s of servers)s.close();process.exitCode=1;
});

