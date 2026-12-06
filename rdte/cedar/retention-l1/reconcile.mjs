// Independent terminal oracle of persisted retention and post-quarantine
// real Chromium/Firefox/WebKit original application-bootstrap receipts.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const [evidenceArg]=process.argv.slice(2);
assert.ok(evidenceArg);
const root=resolve(evidenceArg);
const receipt=JSON.parse(await readFile(join(root,'retention.json')));
assert.equal(receipt.status,'PASS',receipt.firstFailure);
const expected=[
 'exactPinnedReleaseCatalog','unknownOfflinePreventsGC',
 'ownerDeniedWithoutExplicitGrant','rollbackInstallNoticeRetainAll',
 'offlineInstallPinsOldVersion','sourceNoticeHoldStillPinsOldVersion',
 'onlyFourOldOnlyObjectsEligible','stalePlanRejected',
 'corruptUnrootedCASObjectRefused','crashBeforeCommitRestoresObject',
 'crashAfterCommitConfirmsQuarantine','noActiveReleaseObjectsEligible',
 'originalSourceNoticesReachableAfterQuarantine',
 'currentCabinRematerializedAfterGC',
 'historicalReleaseNotSilentlyMaterializedAfterRetirement'
];
assert.deepEqual(Object.keys(receipt.controls).sort(),[...expected].sort());
for(const name of expected)assert.equal(receipt.controls[name],true,name);
assert.deepEqual(receipt.retention,{
 sourceObjects:21,currentObjects:17,quarantinedObjects:4,
 missingOldOnly:4,stillVerifiedCurrentPaths:17,
 historicalSourceArtifact:receipt.source.v1.pin,
 currentCabinPin:receipt.source.v2.pin,neverPhysicallyDeleted:true
});
const engines=[];
for(const name of ['chromium','firefox','webkit']){
 const row=JSON.parse(await readFile(join(root,name,'browser-matrix.json')));
 assert.equal(row.status,'PASS',name+': '+row.firstFailure);
 assert.equal(row.runs.length,4);
 for(const test of row.runs){
  assert.equal(test.status,'PASS');
  assert.equal(test.controls.wrongPin,true);
  assert.equal(test.controls.unadmittedDiagnostic,true);
  assert.equal(test.controls.explicitReadOnlyDiagnostic,true);
  assert.equal(test.controls.corruptShimRefused,true);
  assert.equal(test.controls.verifiedShimDisposal,true);
  assert.equal(test.controls.zeroPageErrors,true);
 }
 engines.push({name,version:row.browserVersion,realContexts:row.runs.length,
  httpRows:row.requests.length});
}
const result={scope:'CEDAR_L1_INDEPENDENT_RETENTION_AND_BROWSER_ORACLE',
 status:'PASS',sourceReleasePin:receipt.source.v1.pin,
 retainedReleasePin:receipt.source.v2.pin,
 independentRetentionControls:expected.length,
 beforeCASObjects:21,afterCASObjects:17,quarantinedButNotDeleted:4,
 browsers:engines,
 actualPhysicalOfflineLease:false,
 realPolicyOwnerGrant:false,
 productionGCDeletion:false,realPowerCutFsync:false,
 productNativeSaveMigration:false};
await writeFile(join(root,'terminal.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
