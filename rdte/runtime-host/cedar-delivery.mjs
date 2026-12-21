import { resolve } from './cedar-core.mjs';
import { digest } from './portable-project.mjs';
import { cedarHostOptions } from './host-feedback.mjs';
const encoder = new TextEncoder();
const profiles = ['stock', 'modlab'];
// This host owns the delivery contract. This admission covers byte selection
// only. Runtime compatibility and device qualification remain separate gates.
export async function createCedarDelivery(entries, engines) {
  const available = profiles.filter(id => engines.includes(id));
  const artifacts = entries.filter(e => e.onDemand === 'content' || available.some(id => e.onDemand === 'engine:' + id))
    .map((e, i) => ({ id: 'file-' + i, url: e.url, sha256: e.sha256, size: e.size }));
  const selected = entries.filter(e => e.onDemand === 'content' || available.some(id => e.onDemand === 'engine:' + id));
  const components = ['content', ...available.map(id => 'engine:' + id)].map(id => ({
    id, requires: [], artifacts: artifacts.filter((a, i) => selected[i].onDemand === id).map(a => a.id)
  }));
  const declared = available.map(id => ({ id: id + '-offline', job: 'offline-play',
    requires: ['runtime.wasm', 'storage.indexeddb', 'storage.cache-api', 'runtime.service-worker', 'context.secure'],
    roots: ['content', 'engine:' + id] }));
  const body = { schema: 1, artifacts, components, profiles: declared };
  const release = 'oxce-' + await digest(encoder.encode(JSON.stringify(body)));
  return { manifest: { ...body, release }, policy: { admittedRelease: release,
    admittedProfiles: available.map(id => id + '-offline') } };
}
export function planCedarDelivery(manifest, policy, observation, engine) {
  if (!profiles.includes(engine)) throw new Error('Unknown engine');
  return resolve(manifest, cedarHostOptions(observation, { job: 'offline-play', profile: engine + '-offline',
    admittedRelease: policy?.admittedRelease, admittedProfiles: policy?.admittedProfiles }));
}
