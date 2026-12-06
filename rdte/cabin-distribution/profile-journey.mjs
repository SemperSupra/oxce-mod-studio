// Reuse the actual OXCE native campaign oracle, constrain only source acquisition
// to the admitted stock profile. The original source is not modified.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
const original=await readFile(new URL('../progressive-delivery/dual-workshop.mjs',import.meta.url),'utf8');
let source=original;
function edit(a,b){assert.equal(source.split(a).length,2,'Unexpected product oracle: '+a.slice(0,100));source=source.replace(a,b);}
const storeURL=new URL('./store.mjs',import.meta.url).href;
const selectURL=new URL('./select-stock.mjs',import.meta.url).href;
const originURL=new URL('./origin.mjs',import.meta.url).href;
edit("for (const name of ['PWA_DIRECTORY','EVIDENCE_DIR','RUNTIME_HOST_DIRECTORY']) assert.ok(process.env[name], name);\nconst root = resolve(process.env.PWA_DIRECTORY), evidence = resolve(process.env.EVIDENCE_DIR);",
  "for (const name of ['CEDAR_CABIN_BLUEPRINT','CEDAR_CABIN_PIN','CEDAR_CABIN_SOURCE','EVIDENCE_DIR','RUNTIME_HOST_DIRECTORY']) assert.ok(process.env[name],name);\n"+
  "const evidence=resolve(process.env.EVIDENCE_DIR);\n"+
  "const {openDistribution}=await import("+JSON.stringify(storeURL)+");\n"+
  "const {selectStock}=await import("+JSON.stringify(selectURL)+");\n"+
  "const {createCabinHandler}=await import("+JSON.stringify(originURL)+");\n"+
  "const cabin=await openDistribution(process.env.CEDAR_CABIN_BLUEPRINT,process.env.CEDAR_CABIN_PIN,process.env.CEDAR_CABIN_SOURCE);\n"+
  "const selection=process.env.CEDAR_PROFILE_REPORT ? {allowed:new Set(cabin.plan.artifacts.map(f=>f.url)),report:JSON.parse(await readFile(process.env.CEDAR_PROFILE_REPORT,'utf8'))} : await selectStock(cabin);\n"+
  "const oracleReads=[];const readMetadata=async name=>{assert.ok(selection.allowed.has(name),name);const bytes=await cabin.read(name);oracleReads.push({path:name,bytes:bytes.length});return bytes.toString('utf8');};");
const start=source.indexOf('const server = createServer(async (req,res) => {');
const end=source.indexOf("await new Promise(ok => server.listen(0,'127.0.0.1',ok));",start);
assert.ok(start>0&&end>start,'Original HTTP server boundary missing');
source=source.slice(0,start)+
  "const server=createServer(createCabinHandler(cabin,{allowed:selection.allowed,outage:()=>outage,phase:()=>phase,observe:row=>requests.push(row)}));\n"+
  source.slice(end);
for(const name of ["'release.json'","'precache.json'","release.gameBuild.url","release.sourceSnapshot.url"])
  edit("await readFile(resolve(root,"+name+"),'utf8')","await readMetadata("+name+")");
const first=source.indexOf('  // An unprepared ModLab refuses an origin outage');
const last=source.indexOf('} catch(error) {',first);
assert.ok(first>0&&last>first,'Stock-only journey splice not found');
const stockOnly=[
  "  // Reopen the ordinary native campaign from the previously verified stock closure.",
  "  beginPhase('stock-reopen-offline'); await offline(true);",
  "  await openPage(); await prepare('play'); await loadExisting();",
  "  const restored=await save('stock-profile-offline-restored'); sameCampaign(stock.game,restored.game);",
  "  await quit(); const final=await diagnostics('stock-profile-exit'); checkReceipt(final,'stock','play');",
  "  assert.equal(final.exitCode,0); assert.equal(final.error,null);",
  "  const offlineReport=finishPhase();assert.equal(offlineReport.bodyBytes,0);",
  "  result.runs.push({mode:'stock-restore-offline',saveSha256:restored.sha256,naturalExit:0});",
  "  await page.close();",
  "  assert.deepEqual(errors,[]);result.sameCampaign=true;result.originOutageEnforced=true;result.result='PASS';",
  ""
].join('\n');
source=source.slice(0,first)+stockOnly+source.slice(last);
edit('  result.pageErrors=errors; result.console=consoleMessages; result.requests=requests;',
  '  result.pageErrors=errors; result.console=consoleMessages; result.requests=requests;\n'+
  '  const served=requests.filter(r=>r.status===200);const unauthorized=served.filter(r=>!selection.allowed.has(r.path));\n'+
  '  result.profileSelection={...selection.report,oracleReads,successfulRequests:served.length,unauthorizedRequests:unauthorized};\n'+
  '  if(result.result==="PASS")assert.equal(unauthorized.length,0,"Unselected object served");');
const out=resolve('.out/cedar-profile-stock-journey.mjs');
await mkdir(resolve('.out'),{recursive:true});await writeFile(out,source);
const child=spawn(process.execPath,[out],{stdio:'inherit',env:process.env});
child.once('error',e=>{throw e});
child.once('exit',(code,signal)=>{if(signal)throw Error('Journey terminated '+signal);process.exitCode=code??1;});
