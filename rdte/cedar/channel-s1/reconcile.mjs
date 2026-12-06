// Independent terminal oracle of actual Ed25519 channel, two-release
// lifecycle and real browser receipts. Fail the full batch on a missing case.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const [evidenceArg]=process.argv.slice(2);
assert.ok(evidenceArg);
const root=resolve(evidenceArg);
const fork=JSON.parse(await readFile(join(root,'fork.json')));
assert.equal(fork.status,'PASS');
assert.equal(fork.originalReleaseNotModified,true);
assert.equal(fork.wasmNativeArtifactsUnchanged,true);
const required=[
 'unauthorizedSignerRefused','wrongTrustRootRefused',
 'signedContentMutationRefused','expiredMetadataRefused',
 'futureMetadataRefused','initialSignedReleaseAdmission',
 'twoOldSignedClientsPinned','replayedSignedMetadataRefused',
 'corruptNextReleaseRefusedBeforeStage','preCommitInterruptionKeepsOld',
 'postCommitInterruptionReconciled','newClientSelectsSignedNewRelease',
 'separatelySignedMonotonicRollback','oldValidSignatureCannotReverseNewerGeneration',
 'tamperedActivePointerRejected','allActiveLeavesDisposed',
 'zeroBrowserPageErrors'
];
const rows=[];
for(const engine of ['chromium','firefox','webkit']){
 const row=JSON.parse(await readFile(join(root,engine,'signed-channel.json'),'utf8'));
 assert.equal(row.status,'PASS',engine+': '+row.firstFailure);
 assert.equal(row.release1,fork.v1.release);
 assert.equal(row.release2,fork.v2.release);
 assert.equal(row.pin1,fork.v1.pin);
 assert.equal(row.pin2,fork.v2.pin);
 assert.match(row.rootFingerprint,/^[a-f0-9]{64}$/);
 assert.deepEqual(Object.keys(row.controls).sort(),[...required].sort(),
  engine+': missing negative/failure/recovery control');
 for(const name of required)assert.equal(row.controls[name],true,engine+': '+name);
 assert.equal(row.finalState.generation,3);
 assert.equal(row.finalState.release,fork.v1.release);
 assert.equal(row.finalState.target,'v1');
 assert.equal(row.finalState.blueprintPin,fork.v1.pin);
 assert.ok(row.requests.length>=20);
 assert.ok(row.requests.some(x=>x.kind==='channel'&&x.generation===1));
 assert.ok(row.requests.some(x=>x.kind==='channel'&&x.generation===2));
 assert.ok(row.requests.some(x=>x.kind==='channel'&&x.generation===3));
 rows.push({engine,browserVersion:row.browserVersion,
  checkedControls:required.length,httpRequests:row.requests.length,
  publisherRootFingerprint:row.rootFingerprint});
}
const result={scope:'CEDAR_S1_INDEPENDENT_THREE_BROWSER_SIGNED_CHANNEL',
 status:'PASS',sourceRelease:fork.v1.release,newRelease:fork.v2.release,
 originalWasiNativeByteIdentitiesPreserved:true,release2NewObjects:fork.sharedStore.secondNewObjects,
 release2ReusedObjects:fork.sharedStore.secondReusedObjects,
 release2NewBytes:fork.sharedStore.secondNewBytes,browsers:rows,
 producerPrivateKeyRetention:'NONE_IN_ARTIFACT',
 approval:'EXPERIMENTAL_ONLY',
 TUF:'NOT_IMPLEMENTED',secureTime:'DETERMINISTIC_FIXTURE_CLOCK',
 multiwriterProtection:'NOT_IMPLEMENTED',powerFailFSync:'NOT_QUALIFIED',
 offlineLeases:'NOT_QUALIFIED'};
await writeFile(join(root,'terminal.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
