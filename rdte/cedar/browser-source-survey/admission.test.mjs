import assert from 'node:assert/strict';
import {admittedCapabilities,resolveWithEvidence} from './admission.mjs';
const now=100,scope='session-A',oracle='pixel-v1';
const q=[{id:'graphics.webgl',level:'verified',oracle},{id:'graphics.canvas',level:'operational',oracle}];
const receipt=id=>({id,scope,oracle,observed:90,expires:110,advertised:true,authorized:true,operational:true,verified:true});
const canvas=receipt('graphics.canvas'),gl=receipt('graphics.webgl');
assert.deepEqual(admittedCapabilities(q,[canvas,gl],scope,now),['graphics.canvas','graphics.webgl']);
for(const patch of [{verified:false},{operational:false},{authorized:false},{advertised:false},{scope:'other'},{oracle:'other'},{expires:100},{observed:101}]){
 assert.deepEqual(admittedCapabilities(q,[canvas,{...gl,...patch}],scope,now),['graphics.canvas']);
}
assert.throws(()=>admittedCapabilities(q,[gl,gl],scope,now));
const a={id:'module',url:'module.mjs',size:1,sha256:'a'.repeat(64)};
const manifest={schema:1,release:'fixture',artifacts:[a],components:[{id:'renderer',requires:[],artifacts:['module']}],profiles:[{id:'gl',job:'render',requires:['graphics.webgl'],roots:['renderer']},{id:'canvas',job:'render',requires:['graphics.canvas'],roots:['renderer']}]};
const options={job:'render',admittedRelease:'fixture',admittedProfiles:['gl','canvas']};
assert.equal(resolveWithEvidence(manifest,options,q,[canvas,gl],scope,now).profile,'gl');
assert.equal(resolveWithEvidence(manifest,options,q,[canvas,{...gl,operational:false}],scope,now).profile,'canvas');
assert.throws(()=>resolveWithEvidence(manifest,{...options,profile:'gl'},q,[canvas],scope,now));
console.log('Evidence admission controls passed');
