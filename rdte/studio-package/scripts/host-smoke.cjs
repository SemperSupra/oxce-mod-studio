const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('playwright');
const {runTests} = require('@vscode/test-web');
const evidence = path.resolve(process.env.STUDIO_EVIDENCE || '.out/evidence');
fs.mkdirSync(evidence, {recursive:true});
const executablePath = process.env.STUDIO_CHROMIUM;
if (!executablePath) throw new Error('STUDIO_CHROMIUM must identify an installed Chromium executable');
const launch = chromium.launch.bind(chromium);
let activePage, firstDone = false, staleDone = false, yamlDone = false;
let firstStarted = false, staleStarted = false, yamlStarted = false;
const pending = [], errors = [];
chromium.launch = async options => {
  const browser = await launch({...options, executablePath});
  const create = browser.newContext.bind(browser);
  browser.newContext = async options => {
    const context = await create({...options, viewport:{width:1440,height:960}});
    context.on('page', page => { activePage = page; });
    return context;
  };
  return browser;
};
async function field() {
  for (let attempt=0;attempt<200;attempt++) {
    for (const frame of activePage?.frames() || []) {
      const input = frame.locator('input[data-field="accuracySnap"]');
      if (await input.count() && await input.isVisible()) return {frame,input};
    }
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('Weapon inspector numeric input did not become visible');
}
async function interact(stale) {
  const {frame,input} = await field();
  await input.fill(stale ? '57' : '55');
  await input.press('Tab');
  const status = frame.locator('#status');
  await status.waitFor({state:'visible'});
  for(let n=0;n<100;n++) {
    const text=await status.textContent();
    if(stale ? text.includes('Source changed') : text.includes('Applied to authoritative')) break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  const text=await status.textContent();
  if(stale) {
    if(!text.includes('Source changed') || await input.inputValue()!=='55') throw new Error('Stale edit did not visibly reject and restore input');
    staleDone=true;
  } else {
    if(!text.includes('Applied to authoritative') || await input.inputValue()!=='55') throw new Error('Actual numeric edit did not acknowledge');
    firstDone=true;
  }
  await activePage.screenshot({path:path.join(evidence,stale?'stale-inspector-rejected.png':'source-edit-applied.png'),animations:'disabled'});
}
async function showYamlDiagnostic() {
  const panel = activePage.locator('.markers-panel');
  await panel.waitFor({state:'visible'});
  for(let n=0;n<40;n++) {
    const text=await panel.innerText();
    if(text.includes('10-core.rul') && /Ln\s+\d+/.test(text)) break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  const text=await panel.innerText();
  if(!text.includes('10-core.rul') || !/Ln\s+\d+/.test(text)) {
    throw new Error('Problems panel did not visibly show the ruleset filename and diagnostic line: '+text);
  }
  fs.writeFileSync(path.join(evidence,'yaml-problems-visible.txt'),text+'\n');
  await activePage.screenshot({path:path.join(evidence,'yaml-syntax-error-problems.png'),animations:'disabled'});
  yamlDone=true;
}
const originalLog = console.log.bind(console);
console.log = (...args) => {
  originalLog(...args);
  const message=args.join(' ');
  if(message.includes('SF_BROWSER_READY') && !firstStarted) {
    firstStarted=true;
    pending.push(interact(false).catch(e=>errors.push(String(e))));
  }
  if(message.includes('SF_STALE_READY') && !staleStarted) {
    staleStarted=true;
    pending.push(interact(true).catch(e=>errors.push(String(e))));
  }
  if(message.includes('SF_YAML_ERROR_READY') && !yamlStarted) {
    yamlStarted=true;
    pending.push(showYamlDiagnostic().catch(e=>errors.push(String(e))));
  }
};
// VS Code chooses the test host from the containing development extension.
// This extra qualification runner is not shipped in the VSIX; its product files stay unchanged.
fs.copyFileSync(path.resolve('dist/web-test.js'),path.resolve('.out/vsix/extension/qualification-web-test.js'));
const timeout = setTimeout(()=>{console.error('Browser host qualification timed out');process.exit(1);},180000);
runTests({browserType:'chromium',quality:'stable',commit:'661626d0e72f97806550790a98fb87116c9db825',
  extensionDevelopmentPath:path.resolve('.out/vsix/extension'),extensionTestsPath:path.resolve('.out/vsix/extension/qualification-web-test.js'),
  extensionPaths:[path.resolve('.out/providers/vscode-yaml/extension')],
  folderPath:path.resolve('.out/fixture'),headless:true,verbose:true,port:3297})
  .then(async()=>{
    clearTimeout(timeout);
    await Promise.all(pending);
    if(errors.length || !firstDone || !staleDone || !yamlDone) throw new Error(JSON.stringify({errors,firstDone,staleDone,yamlDone}));
    fs.writeFileSync(path.join(evidence,'browser-controls.json'),JSON.stringify({actualInspectorEdit:true,
      staleEditRejected:true,inputRestored:true,sourceRestored:true,yamlProblemsVisible:true,
      humanAcceptance:'NOT_RUN'},null,2)+'\n');
    originalLog('ACTUAL_PACKAGED_VSIX_SIGNAL_FRONTIER_BROWSER_PASS');
    process.exit(0);
  }).catch(error=>{console.error(error);process.exit(1);});
