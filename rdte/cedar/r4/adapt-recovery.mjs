#!/usr/bin/env node
// Test-only adapter: keep the complete upstream recovery oracle but inspect the
// R4 digest cache key instead of the prior URL-keyed cache entry.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const [input,output]=process.argv.slice(2);
assert.ok(input&&output);
const raw=await readFile(input);
const blob=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
assert.equal(blob,'6421b0b1a41ad769b43dbd9da261c142b246a7e0','Wrong original recovery oracle');
let source=raw.toString('utf8');
const before='target_url = origin.url + quote(target, safe="/")';
const after="target_url = origin.url + '__objects__/' + wasm['sha256']";
assert.equal(source.split(before).length,2,'Unexpected cache lookup source');
source=source.replace(before,after);
assert.equal(source.split('observe_cache(page, target_url)').length,5,'Original four lookup points must remain');
assert.ok(source.includes('Required stock WASM did not undergo the intended partial-body failure'));
assert.ok(source.includes('Recovered cached stock WASM does not match the pinned executable'));
await writeFile(output,source);
console.log(JSON.stringify({scope:'R4_RECOVERY_ORACLE_KEY_ADAPTATION',originalBlob:blob,
  change:'only URL-keyed cache probe to digest-key probe',productSourceChanged:false,
  retainedSafetyAssertions:true}));
