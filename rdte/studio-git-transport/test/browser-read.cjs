const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {createRequire} = require('node:module');
const requireStudio = createRequire(path.resolve(process.env.STUDIO_QA_SOURCE, 'rdte/studio-workspace/packages/weapon-editor/package.json'));
const {chromium} = requireStudio('playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.STUDIO_GIT_EVIDENCE); fs.mkdirSync(output, {recursive:true});
const requests = [], responses = [], errors = [];
const server = http.createServer((request, response) => {
  if(request.url === '/') {response.setHeader('Content-Type','text/html');response.end('<!doctype html><title>Studio Git transport qualification</title><p>Public repository byte transport check</p>');return;}
  const allowed = {'/src/index.mjs':'src/index.mjs','/src/github.mjs':'src/github.mjs',
    '/src/indexeddb.mjs':'src/indexeddb.mjs','/test/adoption-cases.mjs':'test/adoption-cases.mjs'};
  if(!allowed[request.url]) {response.writeHead(404);response.end();return;}
  response.setHeader('Content-Type','text/javascript');fs.createReadStream(path.join(root, allowed[request.url])).pipe(response);
});
let browser;
async function main() {
  await new Promise(resolve => server.listen(3308, '127.0.0.1', resolve));
  browser = await chromium.launch({executablePath:process.env.STUDIO_CHROMIUM,headless:true});
  const page = await browser.newPage();
  page.on('pageerror',error=>errors.push(String(error)));
  await page.route('**/*',route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.origin!=='http://127.0.0.1:3308' && url.origin!=='https://api.github.com') return route.abort();
    if(url.origin==='https://api.github.com') requests.push({url:url.href,method:request.method(),authorizationPresent:Boolean(request.headers().authorization)});
    return route.continue();
  });
  page.on('response',response=>{
    if(response.url().startsWith('https://api.github.com/')) responses.push({url:response.url(),status:response.status(),allowOrigin:response.headers()['access-control-allow-origin']??null});
  });
  await page.goto('http://127.0.0.1:3308/');
  const receipt=await page.evaluate(async()=>{
    const {createGitHubRepository}=await import('/src/github.mjs');
    const {sha256}=await import('/src/index.mjs');
    const transport=createGitHubRepository({owner:'SemperSupra',repo:'oxce-mod-studio'});
    const root='rdte/portfolio-snapshot/signal-frontier';
    const sourcePath=root+'/user/mods/signal-frontier/Ruleset/10-core.rul';
    const snapshot=await transport.readSnapshot({commit:'af3f9ec846c5745f756ae6041ba5977e4116411d',roots:[sourcePath,root+'/modstudio.project.json']});
    if(snapshot.files.length!==2)throw new Error('Public fixture file count differs');
    const files=await Promise.all(snapshot.files.map(async file=>({path:file.path,size:file.bytes.length,baseBlobSha1:file.baseBlobSha1,sha256:await sha256(file.bytes)})));
    if(files.find(file=>file.path===sourcePath).sha256!=='007f9525998523d0cc12b3a646a3b92a3480d16660a840b7a4a4cf2851c4101a')throw new Error('Pinned source hash differs');
    const descriptor=JSON.parse(new TextDecoder().decode(snapshot.files.find(file=>file.path.endsWith('modstudio.project.json')).bytes));
    if(descriptor.id!=='signal-frontier')throw new Error('Unexpected public project descriptor');
    return {schema:1,status:'pass',scope:'REAL_BROWSER_GITHUB_PUBLIC_GIT_OBJECT_READ',repository:snapshot.repository,
      commit:snapshot.commit,gitTreeSha1:snapshot.gitTreeSha1,files,browserCors:true,credentialUsed:false,
      authenticatedPrivateGit:'NOT_RUN',actualCommitMutation:'NOT_RUN',engineSemanticValidation:'NOT_RUN'};
  });
  if(requests.some(r=>r.method!=='GET'||r.authorizationPresent)||requests.length!==4)throw new Error('Public read sent an unexpected request');
  if(responses.length!==4||responses.some(r=>r.status!==200))throw new Error('Git object response status differs');
  fs.writeFileSync(path.join(output,'browser-git-receipt.json'),JSON.stringify({...receipt,browserVersion:browser.version(),requests,responses},null,2)+'\n');
  const adoption=await page.evaluate(async()=>{
    const {exerciseCleanAdoption}=await import('/test/adoption-cases.mjs');return exerciseCleanAdoption();
  });
  fs.writeFileSync(path.join(output,'browser-adoption-receipt.json'),JSON.stringify({...adoption,browserVersion:browser.version()},null,2)+'\n');
  console.log('REAL_BROWSER_GITHUB_OBJECT_READ_AND_CLEAN_ADOPTION_PASS');
}
const timeout=setTimeout(()=>{console.error('Browser Git read timed out');process.exit(1);},150000);
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  clearTimeout(timeout);fs.writeFileSync(path.join(output,'browser-errors.json'),JSON.stringify(errors,null,2)+'\n');
  if(browser)await browser.close();server.close();
});
