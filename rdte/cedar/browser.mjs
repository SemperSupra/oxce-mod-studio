// OXCE host adapter for the bounded Cedar experiment. No downloader or save owner.
import { planOXCE, assertOXCEBindings } from './adapters/oxce.mjs';
import { FACTORY_CAPABILITY, validateEmscriptenBytes } from './emscripten-contract.mjs';

let policy;
const catalogs = new Map();
let observation = { state: 'not-requested' };
export async function initializeCedar() {
  const response = await fetch(new URL('../cedar-policy.json', import.meta.url), { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error('Cedar release catalog is unavailable');
  policy = await response.json();
  if (policy?.format !== 'cedar-oxce/rdte-v1' || policy.scope !== 'rdte' || !Array.isArray(policy.admittedProfiles)) {
    throw new Error('Unsupported Cedar release catalog');
  }
}

async function catalogFor(engineId) {
  if (catalogs.has(engineId)) return catalogs.get(engineId);
  const entry = policy.catalogs[engineId];
  if (!entry || entry.url !== `cedar-${engineId}.json` || !Number.isSafeInteger(entry.size) || entry.size < 1 || entry.size > 4 * 1024 * 1024) {
    throw new Error('Cedar engine catalog is not admitted');
  }
  const response = await fetch(new URL(`../${entry.url}`, import.meta.url), { credentials: 'omit', redirect: 'error' });
  if (!response.ok || !response.body) throw new Error('Cedar engine catalog is unavailable');
  const reader = response.body.getReader(), data = new Uint8Array(entry.size); let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      if (length + value.length > data.length) throw new Error('Cedar engine catalog exceeds admitted size');
      data.set(value, length); length += value.length;
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (length !== entry.size || digest !== entry.sha256) throw new Error('Cedar engine catalog differs from admitted identity');
  const manifest = JSON.parse(new TextDecoder().decode(data)); catalogs.set(engineId, manifest); return manifest;
}

export async function selectCedar({ release, source, build, engineId, mode }) {
  if (!policy) throw new Error('Cedar has not read its release policy');
  // This is the latest attempt, not the host's installed or active inventory.
  // A failed new request must never inherit an older session's success receipt.
  observation = { state: 'resolving', requested: { engineId, mode }, release: policy.release };
  // The baseline probe establishes a prerequisite, never engine qualification.
  let wasm = false;
  try { wasm = WebAssembly.validate(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)); } catch {}
  const manifest = await catalogFor(engineId);
  const plan = planOXCE(manifest, { engineId, mode, host: wasm ? ['browser', 'wasm', FACTORY_CAPABILITY] : ['browser', FACTORY_CAPABILITY],
    admittedProfiles: policy.admittedProfiles, admittedRelease: policy.release });
  assertOXCEBindings(plan, { release, source, build, engineId, mode });
  observation = { state: 'resolved', requested: { engineId, mode }, release: plan.release, profile: plan.profile, job: plan.job,
    requires: plan.requires, components: [...plan.components], artifactCount: plan.artifacts.length,
    uniqueBytes: plan.uniqueBytes, materializedBytes: plan.materializedBytes, hostReferencesMatch: true };
  return plan;
}

export function bindCedarEngine(plan, inputs) { return assertOXCEBindings(plan, inputs); }
export async function validateCedarWasm(plan, inputs, bytes) {
  assertOXCEBindings(plan, inputs);
  const verification = await validateEmscriptenBytes(inputs.engine, bytes);
  observation = { ...observation, verification };
  return verification;
}
export function preparedCedar(receipt) {
  if (observation.job !== `oxce.${receipt.mode}` || observation.profile !== `oxce.${receipt.engine.variant}.${receipt.mode}`) {
    throw new Error('Prepared host receipt differs from the resolved Cedar job');
  }
  observation = { ...observation, state: 'prepared', receipt: { runId: receipt.runId, mode: receipt.mode,
    engine: receipt.engine, source: receipt.source, archiveSha256: receipt.archiveSha256 } };
}
export function observedCedar(state) { observation = { ...observation, state }; }
export function cedarStatus() { return structuredClone(observation); }
