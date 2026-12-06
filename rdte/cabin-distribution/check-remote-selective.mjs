// Fail closed if selection or product oracle did not preserve all required contracts.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [evidenceDir,work]=process.argv.slice(2);
const receipt=JSON.parse(readFileSync(join(evidenceDir,'progressive-dual-receipt.json')));
const remote=JSON.parse(readFileSync(join(work,'remote-selection.json')));
const profile=JSON.parse(readFileSync(join(work,'stock-profile.json')));
assert.equal(remote.status,'PASS');
assert.equal(receipt.result,'PASS');
assert.equal(receipt.sameCampaign,true);
assert.equal(receipt.originOutageEnforced,true);
assert.deepEqual(receipt.pageErrors,[]);
assert.deepEqual(receipt.runs.map(r=>r.mode),['stock','stock-restore-offline']);
assert.equal(profile.includesStockCorrespondingSource,true);
assert.equal(profile.stockSourceParts,5);
assert.equal(profile.excludesModLab,true);
assert.equal(receipt.profileSelection.unauthorizedRequests.length,0);
assert.equal(remote.report.selectedObjects,996);
assert.equal(remote.report.selectedUniqueBytes,94218005);
assert.equal(remote.report.selectedPaths,1006);
assert.equal(remote.measured.materializationObjectRequests,996);
assert.ok(remote.measured.netAvoidedObjectBytes>0);
assert.equal(receipt.phases['stock-reopen-offline'].bodyBytes,0);
const result={scope:'ACTUAL_REMOTE_SELECTED_STOCK_AND_NATIVE_OFFLINE',status:'PASS',
  selectedPaths:remote.report.selectedPaths,selectedUniqueBytes:remote.report.selectedUniqueBytes,
  fullObjectBytes:remote.measured.fullObjectBytes,remoteBodyBytes:remote.measured.remoteBodyBytes,
  originRequests:remote.measured.requests,retainedSourceParts:profile.stockSourceParts,
  nativeStockAndOffline:true,modlabAbsent:true,physicalMemoryBenchmark:'NOT_RUN',
  productionRemoteAuth:'NOT_QUALIFIED'};
writeFileSync(join(evidenceDir,'remote-selective-result.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
