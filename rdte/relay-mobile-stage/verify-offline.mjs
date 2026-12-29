/* Independent offline identity witness for exact staged A/B package. */
import { readFile,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function read(root,path) { return readFile(`${root}/${path}`); }
async function json(root,path) { return JSON.parse(await read(root,path)); }
async function witness(root) {
  const shell=await json(root,'precache.json');
  const release=await json(root,'release.json');
  const worker=(await read(root,'sw.js')).toString('utf8');
  assert.equal(sha(JSON.stringify(shell.files)),shell.release);
  assert(worker.includes(`const RELEASE_ID = '${shell.release}';`));
  const entries=new Map(shell.files.map(entry=>[entry.url,entry]));
  const hosts={};
  for(const path of ['app.mjs','styles.css']) {
    const entry=entries.get(path), bytes=await read(root,path);
    assert.equal(entry.offline,true);assert.equal(entry.onDemand,undefined);
    assert.equal(entry.sha256,sha(bytes));assert.equal(entry.size,bytes.length);
    hosts[path]=entry;
  }
  const cedarRef=release.cedar.manifest;
  const cedarBytes=await read(root,cedarRef.url), cedar=JSON.parse(cedarBytes);
  assert.equal(sha(cedarBytes),cedarRef.sha256);assert.equal(cedarBytes.length,cedarRef.size);
  assert.equal(cedar.release,release.cedar.policy.admittedRelease);
  const {release:cedarID,...body}=cedar;
  assert.equal('oxce-'+sha(JSON.stringify(body)),cedarID);
  const onDemand=new Map(shell.files.filter(entry=>['content','engine:stock','engine:modlab'].includes(entry.onDemand)).map(entry=>[entry.url,entry]));
  assert.equal(cedar.artifacts.length,onDemand.size);
  const seen=new Set();
  for(const artifact of cedar.artifacts) {
    const entry=onDemand.get(artifact.url);assert(entry);assert(!seen.has(artifact.url));seen.add(artifact.url);
    assert.equal(entry.sha256,artifact.sha256);assert.equal(entry.size,artifact.size);
    const bytes=await read(root,artifact.url);
    assert.equal(sha(bytes),artifact.sha256);assert.equal(bytes.length,artifact.size);
  }
  assert(!seen.has('styles.css'));assert(!seen.has('app.mjs'));
  return {precacheRelease:shell.release,releaseJsonSha256:sha(await read(root,'release.json')),swSha256:sha(await read(root,'sw.js')),hosts,cedarID,cedarManifestSha256:cedarRef.sha256,cedarArtifacts:seen.size};
}
const baseline=await witness('seed/preview'),candidate=await witness('candidate/preview');
assert.notEqual(baseline.precacheRelease,candidate.precacheRelease);
assert.notEqual(baseline.swSha256,candidate.swSha256);
assert.notEqual(baseline.hosts['app.mjs'].sha256,candidate.hosts['app.mjs'].sha256);
assert.notEqual(baseline.hosts['styles.css'].sha256,candidate.hosts['styles.css'].sha256);
assert.equal(baseline.cedarID,candidate.cedarID);
assert.equal(baseline.cedarManifestSha256,candidate.cedarManifestSha256);
assert.equal(baseline.releaseJsonSha256,candidate.releaseJsonSha256);
const receipt={baseline,candidate,disposition:'Shell identity changes; Cedar on-demand delivery and release.json remain unchanged; normal full source pipeline and new staged precache/SW identity required before adoption; no offline play/device acceptance.'};
await writeFile('offline-identity.json',JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt,null,2));
