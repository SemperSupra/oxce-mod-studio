const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash} = require('node:crypto');
const {downloadAndUnzipVSCode,runTests,runVSCodeCommand} = require('@vscode/test-electron');
const {chromium} = require('playwright');
const evidence = path.resolve('.out/native-evidence'), fixture = path.resolve('.out/fixture');
const profile = path.resolve('.out/native-profile'), extensions = path.resolve('.out/native-extensions');
const qa = path.resolve('.out/native-qa'), repo = path.resolve('../../../..');
for(const directory of [evidence,fixture,qa,path.join(profile,'User')]) fs.mkdirSync(directory,{recursive:true});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const source = path.resolve('.out/browser-evidence');
const verified = JSON.parse(fs.readFileSync(path.join(source,'archive-verification.json')));
const vsix = path.join(source,'oxce-mod-studio-0.0.1.vsix');
if(hash(fs.readFileSync(vsix))!==verified.archive_sha256) throw new Error('Native input is not the browser-qualified VSIX');
const yaml = path.join(source,'vscode-yaml-2.0.0-400.vsix');
if(hash(fs.readFileSync(yaml))!=='4bba62ccda962b720dcb0829e85cf4109c94e86653dcd39fd7500c3687ad8c60') throw new Error('YAML provider digest mismatch');
fs.writeFileSync(path.join(profile,'User/settings.json'),JSON.stringify({'files.associations':{'*.rul':'yaml'},
  'yaml.validate':true,'yaml.schemaStore.enable':false,'redhat.telemetry.enabled':false,
  'telemetry.telemetryLevel':'off','security.workspace.trust.enabled':false,'extensions.autoUpdate':false,
  'chat.disableAIFeatures':true,'workbench.secondarySideBar.defaultVisibility':'hidden'}));
fs.writeFileSync(path.join(qa,'package.json'),JSON.stringify({name:'studio-native-qa',publisher:'sempersupra',version:'0.0.0',
  engines:{vscode:'^1.96.0'},browser:'./activation.js',activationEvents:['*'],capabilities:{virtualWorkspaces:true}}));
fs.writeFileSync(path.join(qa,'activation.js'),'exports.activate = () => {};\n');
fs.copyFileSync(path.resolve('dist/web-test.js'),path.join(qa,'native-test.js'));
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
let browser, page;
async function ready(name) {
  for(let n=0;n<900;n++) { if(fs.existsSync(path.join(fixture,name+'.ready'))) return; await delay(100); }
  throw new Error('Native worker phase absent: '+name);
}
async function field() {
  for(let n=0;n<200;n++) {
    for(const frame of browser.contexts().flatMap(context=>context.pages()).flatMap(candidate=>candidate.frames())) {
      const input=frame.locator('input[data-field="accuracySnap"]');
      if(await input.count() && await input.isVisible()) return {frame,input};
    }
    await delay(100);
  }
  throw new Error('Native inspector input not visible');
}
async function controls() {
  await ready('SF_BROWSER_READY');
  browser=await chromium.connectOverCDP('http://127.0.0.1:9223');
  const pages=browser.contexts().flatMap(context=>context.pages());
  page=pages.find(candidate=>candidate.url().includes('workbench')) ?? pages[0];
  if(!page) throw new Error('Native workbench page missing');
  await page.setViewportSize({width:1440,height:960});
  for(const stale of [false,true]) {
    if(stale) await ready('SF_STALE_READY');
    const {frame,input}=await field(); await input.fill(stale?'57':'55'); await input.press('Tab');
    for(let n=0;n<100;n++) {
      const status=await frame.locator('#status').textContent();
      if(status.includes(stale?'Source changed':'Applied to authoritative')) break;
      await delay(100);
    }
    const status=await frame.locator('#status').textContent();
    if(!status.includes(stale?'Source changed':'Applied to authoritative') || await input.inputValue()!=='55') throw new Error('Native inspector response mismatch');
    await page.screenshot({path:path.join(evidence,stale?'native-stale-refused.png':'native-source-edited.png'),animations:'disabled'});
  }
  await ready('SF_YAML_ERROR_READY');
  const panel=page.locator('.markers-panel'); await panel.waitFor({state:'visible'});
  const text=await panel.innerText();
  if(!text.includes('10-core.rul') || !/Ln\s+\d+/.test(text)) throw new Error('Native Problems location not visible');
  fs.writeFileSync(path.join(evidence,'native-problems.txt'),text+'\n');
  await page.screenshot({path:path.join(evidence,'native-yaml-problems.png'),animations:'disabled'});
}
async function main() {
  const executable=await downloadAndUnzipVSCode('1.148.0');
  const installRoot=path.dirname(executable);
  const candidates=[path.join(installRoot,'resources/app/product.json'),
    ...fs.readdirSync(installRoot).filter(name=>/^[0-9a-f]{10}$/.test(name))
      .map(name=>path.join(installRoot,name,'resources/app/product.json'))].filter(file=>fs.existsSync(file));
  if(candidates.length!==1) throw new Error('Native VS Code product metadata location is ambiguous or missing');
  const product=JSON.parse(fs.readFileSync(candidates[0]));
  fs.writeFileSync(path.join(evidence,'native-vscode-identity.json'),JSON.stringify({commit:product.commit,
    version:JSON.parse(fs.readFileSync(path.join(path.dirname(candidates[0]),'package.json'))).version,
    productRelativePath:path.relative(installRoot,candidates[0])},null,2)+'\n');
  if(product.commit!=='661626d0e72f97806550790a98fb87116c9db825') throw new Error('Native VS Code revision differs from pinned browser host');
  const args=['--extensions-dir',extensions,'--user-data-dir',profile];
  let install='';
  for(const file of [vsix,yaml]) {
    const result=await runVSCodeCommand([...args,'--install-extension',file,'--force'],{version:'1.148.0'});
    install+=result.stdout+result.stderr;
  }
  const listed=await runVSCodeCommand([...args,'--list-extensions','--show-versions'],{version:'1.148.0'});
  fs.writeFileSync(path.join(evidence,'native-extension-install.log'),install+'\n'+listed.stdout+listed.stderr);
  if(!listed.stdout.includes('sempersupra.oxce-mod-studio@0.0.1') || !listed.stdout.includes('redhat.vscode-yaml@2.0.0')) throw new Error('Native extension installation list differs');
  const ui=controls();
  const test=runTests({vscodeExecutablePath:executable,extensionDevelopmentPath:qa,
    extensionTestsPath:path.join(qa,'native-test.js'),launchArgs:[repo,...args,'--disable-gpu','--skip-welcome',
      '--skip-release-notes','--disable-workspace-trust','--remote-debugging-address=127.0.0.1','--remote-debugging-port=9223']});
  await Promise.all([test,ui]);
  const worker=JSON.parse(fs.readFileSync(path.join(fixture,'native-worker-receipt.json')));
  if(worker.status!=='pass'||worker.hostUiKind!=='desktop') throw new Error('Native worker receipt missing');
  fs.writeFileSync(path.join(evidence,'native-host-receipt.json'),JSON.stringify({status:'pass',scope:'ACTUAL_INSTALLED_NATIVE_VSCODE_WEB_EXTENSION',
    os:{platform:os.platform(),release:os.release(),version:os.version()},vscodeVersion:'1.148.0',vscodeCommit:product.commit,
    vsixSha256:verified.archive_sha256,installed:true,actualInspectorControls:true,worker,
    recipientWindows11Machine:'NOT_RUN',humanAcceptance:'NOT_RUN'},null,2)+'\n');
  console.log('NATIVE_INSTALLED_STUDIO_REPOSITORY_PASS');
}
const timeout=setTimeout(()=>{console.error('Native host qualification timed out');process.exit(1);},360000);
main().then(()=>{clearTimeout(timeout);process.exit(0);}).catch(async error=>{
  console.error(error); fs.writeFileSync(path.join(evidence,'native-failure.txt'),String(error)+'\n');
  if(browser) fs.writeFileSync(path.join(evidence,'native-pages-and-frames.json'),JSON.stringify(browser.contexts().flatMap(context=>context.pages()).map(candidate=>({url:candidate.url(),frames:candidate.frames().map(frame=>({url:frame.url(),name:frame.name()}))})),null,2)+'\n');
  if(page) await page.screenshot({path:path.join(evidence,'native-failure.png')}).catch(()=>{});
  clearTimeout(timeout);process.exit(1);
});
