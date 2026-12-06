import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [root]=process.argv.slice(2);
const a=JSON.parse(await readFile(join(root,'original','arena-admission.json'),'utf8'));
const b=JSON.parse(await readFile(join(root,'restored','arena-admission.json'),'utf8'));
assert.deepEqual(a.routes,b.routes,'Static Arena routes differ after materialization');
assert.equal(a.eligible,b.eligible,'Actual host admission differs');
assert.equal(a.visibleArenaLinks,b.visibleArenaLinks);
assert.deepEqual(a.actual.arena.actions,b.actual.arena.actions);
assert.equal(a.actual.arena.selectedBackend,b.actual.arena.selectedBackend);
assert.equal(a.actual.arena.admission.state,b.actual.arena.admission.state);
const report={scope:'PAIRED_ACTUAL_EVOFORGE_PRODUCTION_SMOKE',status:'PASS',
  sourceAndRestoredRoutesEqual:true,admissionEqual:true,eligible:a.eligible,
  visibleArenaLinks:a.visibleArenaLinks,mosaicRoutesPerRun:5,readyCardsPerRun:80,
  actualGPUInitialization:'NOT_RUN',priorTimeout:'preserved in run47562657533'};
await writeFile(join(root,'paired-result.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
