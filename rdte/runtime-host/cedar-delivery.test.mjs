import test from 'node:test';
import assert from 'node:assert/strict';
import { createCedarDelivery, planCedarDelivery } from './cedar-delivery.mjs';
const entries = ['content', 'engine:stock', 'engine:modlab'].map((onDemand, i) => ({
  url: 'file-' + i, sha256: String(i).repeat(64), size: i + 1, onDemand
}));
const observation = { schema: 1, host: ['runtime.wasm', 'storage.indexeddb', 'storage.cache-api',
  'runtime.service-worker', 'context.secure'] };
test('plans only shared content and selected engine', async () => {
  const { manifest, policy } = await createCedarDelivery(entries, ['stock', 'modlab']);
  const plan = planCedarDelivery(manifest, policy, observation, 'stock');
  assert.deepEqual(plan.artifacts.map(a => a.url), ['file-0', 'file-1']);
  assert.equal(plan.materializedBytes, 3);
});
test('refuses missing capabilities, wrong release and unadmitted profiles', async () => {
  const { manifest, policy } = await createCedarDelivery(entries, ['stock', 'modlab']);
  assert.throws(() => planCedarDelivery(manifest, policy, { schema: 1, host: [] }, 'stock'));
  assert.throws(() => planCedarDelivery(manifest, { ...policy, admittedRelease: 'other' }, observation, 'stock'));
  assert.throws(() => planCedarDelivery(manifest, { ...policy, admittedProfiles: [] }, observation, 'stock'));
});
