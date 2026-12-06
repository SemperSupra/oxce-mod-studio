import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [evidenceDir]=process.argv.slice(2);
const receipt=JSON.parse(readFileSync(join(evidenceDir,'progressive-dual-receipt.json')));
assert.equal(receipt.result,'PASS');
assert.equal(receipt.sameCampaign,true);
assert.equal(receipt.originOutageEnforced,true);
assert.deepEqual(receipt.pageErrors,[]);
assert.equal(receipt.runs.length,2);
assert.deepEqual(receipt.runs.map(r=>r.mode),['stock','stock-restore-offline']);
const select=receipt.profileSelection;assert.ok(select);
assert.equal(select.profile,'oxce.stock.play');
assert.equal(select.unauthorizedRequests.length,0);
assert.equal(select.excludesModLab,true);
assert.equal(select.includesStockCorrespondingSource,true);
assert.ok(select.stockSourceParts>=2&&select.stockSourcePartBytes>0);
assert.ok(select.selectedPaths<select.fullPaths);
assert.ok(select.selectedLogicalBytes<select.fullLogicalBytes);
assert.equal(receipt.phases.boot.modlabRequests,0);
assert.equal(receipt.phases['stock-install'].modlabRequests,0);
assert.equal(receipt.phases['stock-reopen-offline'].bodyBytes,0);
const report={scope:'ACTUAL_STOCK_ONLY_CABIN_CLOSURE',result:'PASS',
  selectedPaths:select.selectedPaths,fullPaths:select.fullPaths,
  selectedLogicalBytes:select.selectedLogicalBytes,fullLogicalBytes:select.fullLogicalBytes,
  excludedLogicalBytes:select.excludedLogicalBytes,
  sourceGate:receipt.sourceGate,gameAndSaveParity:true,offlineRecovery:true,
  completeGame:'NOT_QUALIFIED',generalDynamicClosure:'NOT_QUALIFIED'};
writeFileSync(join(evidenceDir,'stock-profile-outcome.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
