// Require actual stock/ModLab game parity AND measured network savings.
// This does not measure storage allocation, resident RSS or WAN transfer.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [evidenceDir]=process.argv.slice(2);
const result=JSON.parse(readFileSync(join(evidenceDir,'progressive-dual-receipt.json')));
assert.equal(result.result,'PASS','Actual game/oracle failed');
assert.equal(result.sameCampaign,true);
assert.equal(result.originOutageEnforced,true);
assert.deepEqual(result.pageErrors,[]);
const stock=result.phases['stock-install'],modlab=result.phases['modlab-install'];
assert.ok(stock&&modlab,'Missing actual HTTP phase evidence');
assert.equal(stock.modlabRequests,0);
assert.equal(modlab.stockRequests,0);
assert.ok(stock.bodyBytes>0);
const previousModlab=29009811;
const reduction=previousModlab-modlab.bodyBytes;
assert.ok(reduction>0,'Digest body reuse did not reduce later ModLab HTTP body traffic');
const report={scope:'REAL_STOCK_MODLAB_DIGEST_ACQUISITION',result:'PASS',
  priorModlabBodyBytes:previousModlab,observedModlabBodyBytes:modlab.bodyBytes,
  avoidedBodyBytes:reduction,stockBodyBytes:stock.bodyBytes,
  actualGameParity:true,offlinePreserved:true,fullSiteOrWANBenefit:'NOT_QUALIFIED'};
writeFileSync(join(evidenceDir,'r4-digest-outcome.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
