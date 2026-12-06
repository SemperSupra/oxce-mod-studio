// Independent terminal oracle; three real browsers must agree on both pinned
// releases and all refusal/recovery controls must pass.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const [rootArg]=process.argv.slice(2);
assert.ok(rootArg,'Usage: reconcile.mjs EVIDENCE_DIR');
const root=resolve(rootArg);
const fork=JSON.parse(await readFile(join(root,'fork.json')));
assert.equal(fork.status,'PASS');
assert.equal(fork.wasmNativeArtifactsUnchanged,true);
assert.equal(fork.originalReleaseNotModified,true);
assert.equal(fork.licenseAndSourceNoticesPreserved,true);
assert.notEqual(fork.v1.pin,fork.v2.pin);
assert.notEqual(fork.v1.release,fork.v2.release);
assert.equal(fork.sharedStore.secondNewObjects,4);
assert.ok(fork.sharedStore.secondReusedObjects>=13);
assert.ok(fork.sharedStore.secondNewBytes>0&&fork.sharedStore.secondNewBytes<40000);
const engines=['chromium','firefox','webkit'],rows=[];
for(const engine of engines){
 const x=JSON.parse(await readFile(join(root,engine,'actual-two-releases.json')));
 assert.equal(x.status,'PASS',engine+': '+x.firstFailure);
 assert.equal(x.release1,fork.v1.release);
 assert.equal(x.release2,fork.v2.release);
 assert.equal(x.pin1,fork.v1.pin);
 assert.equal(x.pin2,fork.v2.pin);
 for(const [name,value] of Object.entries(x.checks))
  assert.equal(value,true,engine+': '+name);
 assert.ok(x.requests.length>10);
 const faults=x.requests.filter(r=>r.fault==='corrupt');
 assert.ok(faults.some(r=>r.path==='v2/shims/desktop.mjs'));
 assert.ok(faults.some(r=>r.path==='v2/blueprint.json'));
 rows.push({engine,browserVersion:x.browserVersion,
  checkedControls:Object.keys(x.checks),requests:x.requests.length,
  corruptionResponses:faults.length});
}
const report={scope:'CEDAR_M3_THREE_BROWSER_RELEASE_TRANSACTION_RECONCILIATION',
 status:'PASS',sourceRelease:fork.v1.release,stagedRelease:fork.v2.release,
 reusedObjects:fork.sharedStore.secondReusedObjects,
 newObjects:fork.sharedStore.secondNewObjects,newBytes:fork.sharedStore.secondNewBytes,
 engines:rows,signedChannel:false,swReleaseActivation:false,
 durableCrossTabSessionLeases:false};
await writeFile(join(root,'terminal.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
