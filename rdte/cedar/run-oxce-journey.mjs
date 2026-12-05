// Reuse the unchanged real-game journey and add observations at its host boundary.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const driver = await readFile(new URL('../progressive-delivery/dual-workshop.mjs', import.meta.url), 'utf8');
const first = driver.indexOf('async function prepare(mode) {');
const last = driver.indexOf('async function download(selector,name,extension)', first);
assert.ok(first > 0 && last > first);
const original = driver.slice(first, last), closing = original.lastIndexOf('}');
const observations = `
  const cedar = await page.evaluate(async () => (await import('./cedar/browser.mjs')).cedarStatus());
  const variant = mode === 'play' ? 'stock' : 'modlab';
  assert.equal(cedar.job, 'oxce.' + mode);
  assert.equal(cedar.profile, 'oxce.' + variant + '.' + mode);
  assert.equal(cedar.hostReferencesMatch, true);
  assert.ok(cedar.requires.includes('oxce.es-factory.prepared-files.v1'));
  assert.equal(cedar.verification.exactWasmValidated, true);
  assert.equal(cedar.verification.wasmSha256, cedar.receipt.engine.wasmSha256);
  assert.ok(cedar.artifactCount > 800);
  assert.equal(cedar.receipt.mode, mode);
  assert.equal(cedar.receipt.engine.variant, variant);
  assert.equal(cedar.receipt.source.commit, 'd9f00356aa0e1e18935ca246ac3aa05babf3206b');
  assert.equal(cedar.state, mode === 'validate' ? 'exited' : 'running');
  (result.cedar ??= []).push(cedar);
`;
let patched = driver.slice(0, first) + original.slice(0, closing) + observations + original.slice(closing) + driver.slice(last);
const refusal = '  result.unpreparedModlabRefused=true;';
assert.equal(patched.split(refusal).length, 2);
patched = patched.replace(refusal, refusal + `
  const deniedCedar = await page.evaluate(async () => (await import('./cedar/browser.mjs')).cedarStatus());
  assert.equal(deniedCedar.state, 'failed');
  assert.equal(deniedCedar.requested.engineId, 'modlab');
  assert.equal(deniedCedar.requested.mode, 'debug');
  assert.equal(deniedCedar.receipt, undefined);
  result.cedarFailedRequest = deniedCedar;
`);
const out = resolve('.out/cedar-dual-journey.mjs'); await mkdir(resolve('.out'), { recursive: true }); await writeFile(out, patched);
const child = spawn(process.execPath, [out], { stdio: 'inherit', env: process.env });
child.once('error', error => { throw error; });
child.once('exit', (code, signal) => { if (signal) throw new Error('Journey terminated: ' + signal); process.exitCode = code ?? 1; });
