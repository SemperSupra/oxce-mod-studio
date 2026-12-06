// Reuse the unchanged real-game journey and add observations at its host boundary.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const driver = await readFile(new URL('../progressive-delivery/dual-workshop.mjs', import.meta.url), 'utf8');
const first = driver.indexOf('async function prepare(mode) {');
const last = driver.indexOf('async function download(selector,name,extension)', first);
assert.ok(first > 0 && last > first);
const original = driver.slice(first, last), closing = original.lastIndexOf('}');
const observations = `
  const cedar = await page.evaluate(async () => (await import('./cedar/browser.mjs')).cedarStatus());
  const variant = mode === 'play' ? 'stock' : 'modlab';
  assert.equal(cedar.job, 'oxce.' + mode);
  assert.equal(cedar.profile, 'oxce.' + variant + '.' + mode);
  assert.equal(cedar.hostReferencesMatch, true);
  assert.ok(cedar.requires.includes('oxce.es-factory.prepared-files.v1'));
  assert.equal(cedar.verification.exactWasmValidated, true);
  assert.equal(cedar.verification.wasmSha256, cedar.receipt.engine.wasmSha256);
  assert.ok(cedar.artifactCount > 800);
  assert.equal(cedar.receipt.mode, mode);
  assert.equal(cedar.receipt.engine.variant, variant);
  assert.equal(cedar.receipt.source.commit, 'd9f00356aa0e1e18935ca246ac3aa05babf3206b');
  assert.equal(cedar.state, mode === 'validate' ? 'exited' : 'running');
  (result.cedar ??= []).push(cedar);
`;
let patched = driver.slice(0, first) + original.slice(0, closing) + observations + original.slice(closing) + driver.slice(last);
const refusal = '  result.unpreparedModlabRefused=true;';
assert.equal(patched.split(refusal).length, 2);
patched = patched.replace(refusal, refusal + `
  const deniedCedar = await page.evaluate(async () => (await import('./cedar/browser.mjs')).cedarStatus());
  assert.equal(deniedCedar.state, 'failed');
  assert.equal(deniedCedar.requested.engineId, 'modlab');
  assert.equal(deniedCedar.requested.mode, 'debug');
  assert.equal(deniedCedar.receipt, undefined);
  result.cedarFailedRequest = deniedCedar;
`);

// Optional actual retained Cabin origin: keep the complete product oracle, replace
// only its HTTP payload provider and read-only control-metadata source.
if(process.env.CEDAR_CABIN_BLUEPRINT){
  function edit(before,after){assert.equal(patched.split(before).length,2,before);patched=patched.replace(before,after);}
  const storeURL=new URL('../cabin-distribution/store.mjs',import.meta.url).href;
  const originURL=new URL('../cabin-distribution/origin.mjs',import.meta.url).href;
  edit("for (const name of ['PWA_DIRECTORY','EVIDENCE_DIR','RUNTIME_HOST_DIRECTORY']) assert.ok(process.env[name], name);\nconst root = resolve(process.env.PWA_DIRECTORY), evidence = resolve(process.env.EVIDENCE_DIR);",
    "for (const name of ['CEDAR_CABIN_BLUEPRINT','CEDAR_CABIN_PIN','CEDAR_CABIN_SOURCE','EVIDENCE_DIR','RUNTIME_HOST_DIRECTORY']) assert.ok(process.env[name],name);\n"+
    "const evidence=resolve(process.env.EVIDENCE_DIR);\n"+
    "const {openDistribution}=await import("+JSON.stringify(storeURL)+");\n"+
    "const {createCabinHandler}=await import("+JSON.stringify(originURL)+");\n"+
    "const cabin=await openDistribution(process.env.CEDAR_CABIN_BLUEPRINT,process.env.CEDAR_CABIN_PIN,process.env.CEDAR_CABIN_SOURCE);\n"+
    "const oracleReads=[];const readMetadata=async name=>{const bytes=await cabin.read(name);oracleReads.push({path:name,bytes:bytes.length});return bytes.toString('utf8');};");
  const serverStart=patched.indexOf('const server = createServer(async (req,res) => {');
  const serverEnd=patched.indexOf("await new Promise(ok => server.listen(0,'127.0.0.1',ok));",serverStart);
  assert.ok(serverStart>0&&serverEnd>serverStart);
  patched=patched.slice(0,serverStart)+
    "const server=createServer(createCabinHandler(cabin,{outage:()=>outage,phase:()=>phase,observe:row=>requests.push(row)}));\n"+
    patched.slice(serverEnd);
  for(const name of ["'release.json'","'precache.json'","release.gameBuild.url","release.sourceSnapshot.url"])
    edit("await readFile(resolve(root,"+name+"),'utf8')","await readMetadata("+name+")");
  edit("  result.pageErrors=errors; result.console=consoleMessages; result.requests=requests;",
    "  result.pageErrors=errors; result.console=consoleMessages; result.requests=requests;\n"+
    "  const admitted=new Map(cabin.plan.artifacts.map(f=>[f.url,f]));\n"+
    "  const served=requests.filter(r=>r.status===200);const logical=new Map(),digests=new Map();\n"+
    "  for(const row of served){const f=admitted.get(row.path);assert.ok(f,row.path);assert.equal(row.digest,f.sha256);assert.equal(row.bodyBytes,f.size);logical.set(f.url,f);digests.set(f.sha256,f);}\n"+
    "  result.cabinOrigin={scope:'DIRECT_VERIFIED_DIGEST_STORE',blueprintSha256:cabin.blueprintSha256,release:cabin.plan.release,sourceMode:cabin.mode,siteMaterialized:false,totalPaths:cabin.plan.artifacts.length,totalLogicalBytes:cabin.plan.materializedBytes,successfulRequests:served.length,servedPaths:logical.size,servedDigests:digests.size,servedUniqueBytes:[...digests.values()].reduce((n,f)=>n+f.size,0),responseBytes:served.reduce((n,r)=>n+r.bodyBytes,0),oracleReads};");
}

const out = resolve('.out/cedar-dual-journey.mjs'); await mkdir(resolve('.out'), { recursive: true }); await writeFile(out, patched);
const child = spawn(process.execPath, [out], { stdio: 'inherit', env: process.env });
child.once('error', error => { throw error; });
child.once('exit', (code, signal) => { if (signal) throw new Error('Journey terminated: ' + signal); process.exitCode = code ?? 1; });
