// Independent raw browser-first signed channel admission oracle.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const [rootArg]=process.argv.slice(2);assert.ok(rootArg);
const root=resolve(rootArg);
const fork=JSON.parse(await readFile(join(root,'fork.json')));
assert.equal(fork.status,'PASS');
assert.equal(fork.originalReleaseNotModified,true);
const checks=[
 'pinnedBrowserKeyAdmitsSignedV1','twoOldClientsStable',
 'wrongSignerRejectedInBrowser','changedSignedMetadataRejectedInBrowser',
 'expiredPublisherMetadataRejected','futurePublisherMetadataRejected',
 'signedButWrongCabinPinRejected','tamperedEntrypointRejected',
 'malformedChannelRefused','newClientAdmitsVerifiedV2',
 'oldSignedGenerationCannotReplay','signedHigherGenerationRollbackAllowed',
 'sameGenerationDifferentReleaseRefused','allActiveLeavesDisposed',
 'zeroPageErrors'];
const engines=['chromium','firefox','webkit'],rows=[];
for(const name of engines){
 const r=JSON.parse(await readFile(join(root,name,'actual-browser-signature.json')));
 assert.equal(r.status,'PASS',name+': '+r.firstFailure);
 assert.equal(r.release1,fork.v1.release);
 assert.equal(r.release2,fork.v2.release);
 assert.equal(r.pin1,fork.v1.pin);
 assert.equal(r.pin2,fork.v2.pin);
 assert.match(r.rootDigest,/^[a-f0-9]{64}$/);
 assert.deepEqual(Object.keys(r.checks).sort(),[...checks].sort());
 for(const key of checks)assert.equal(r.checks[key],true,name+': '+key);
 assert.ok(r.requests.filter(x=>x.path==='/channel.json').length>=12);
 assert.ok(r.requests.some(x=>x.path==='v1/entry.mjs'));
 assert.ok(r.requests.some(x=>x.path==='v2/entry.mjs'));
 assert.ok(!JSON.stringify(r).includes('PRIVATE KEY-----'));
 rows.push({engine:name,version:r.browserVersion,checks:checks.length,
  requests:r.requests.length,issuerPublicDigest:r.rootDigest});
}
const out={scope:'CEDAR_S2_INDEPENDENT_BROWSER_ED25519_QUALIFICATION',
 status:'PASS',sourceRelease:fork.v1.release,secondRelease:fork.v2.release,
 originalWasiNativeArtifactsUnaffected:true,
 threeIndependentBrowserVerifiers:true,
 browserProof:rows,
 privatePublisherKeysPersisted:false,
 TUF:false,
 signedEntrypointTrust:'TEST_ROOT_PIN_EMBEDDED_OUT_OF_BAND',
 durableAntiReplay:'ORIGIN_LOCALSTORAGE_ONLY_NOT_TAMPER_PROOF',
 secureClock:'BROWSER_CLOCK_NOT_ATTESTED',iosAndroidPhysical:'NOT_RUN'};
await writeFile(join(root,'terminal.json'),JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify(out));
