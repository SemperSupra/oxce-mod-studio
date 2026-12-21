import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareFiles, planWorkspaceChanges } from '../portable-project.mjs';
import { openRepository, openStoredRepository, WorkspaceConflict } from '../../studio-git-transport/src/index.mjs';

const bytes = text => new TextEncoder().encode(text);
const file = (path, text) => ({ path, bytes:bytes(text) });
const baseline = snapshot => new Map(snapshot.files.map(f => [f.path, f.sha256]));
async function setup() {
  const data = new Map();
  const store = {
    async readSource(id) { return structuredClone(data.get(id) ?? null); },
    async updateSource(id, update) {
      const next = update(structuredClone(data.get(id) ?? null));
      data.set(id, structuredClone(next)); return structuredClone(next);
    }
  };
  const first = await openRepository({ store, projectId:'test', repository:'https://example.com/project',
    commit:'a'.repeat(40), files:[file('a.txt','A'), file('b.txt','B')] });
  return [first, await openStoredRepository({ store, projectId:'test' })];
}
async function edit(workspace, path, text) {
  const prior = (await workspace.snapshot()).files.find(f => f.path === path);
  await workspace.writeFiles([{ ...file(path,text), expectedSha256:prior?.sha256 ?? null }]);
}
test('stale editor cannot overwrite a newer edit', async () => {
  const [first, second] = await setup(), loaded = await first.snapshot();
  const proposed = await prepareFiles([file('a.txt','local'), file('b.txt','B')]);
  await edit(second,'a.txt','other');
  assert.equal(planWorkspaceChanges(proposed, loaded, baseline(loaded)).changes.length, 1);
  assert.throws(() => planWorkspaceChanges(proposed, { files:[] }, baseline(loaded)), /Working copy changed/);
  const now = await first.snapshot();
  assert.throws(() => planWorkspaceChanges(proposed, now, baseline(loaded)), /Working copy changed: a.txt/);
  assert.equal(new TextDecoder().decode(now.files.find(f => f.path === 'a.txt').bytes), 'other');
});
test('unrelated edits are preserved and unchanged files are not written', async () => {
  const [first, second] = await setup(), loaded = await first.snapshot();
  const proposed = await prepareFiles([file('a.txt','local'), file('b.txt','B')]);
  await edit(second,'b.txt','other');
  const plan = planWorkspaceChanges(proposed, await first.snapshot(), baseline(loaded));
  assert.deepEqual(plan.changes.map(f => f.path), ['a.txt']);
  await first.writeFiles(plan.changes);
  const result = await first.snapshot();
  assert.equal(new TextDecoder().decode(result.files.find(f => f.path === 'b.txt').bytes), 'other');
});
test('atomic write rejects changes made after planning', async () => {
  const [first, second] = await setup(), loaded = await first.snapshot();
  const proposed = await prepareFiles([file('a.txt','local'), file('b.txt','local')]);
  const plan = planWorkspaceChanges(proposed, loaded, baseline(loaded));
  await edit(second,'b.txt','other');
  await assert.rejects(() => first.writeFiles(plan.changes), WorkspaceConflict);
  const result = await first.snapshot();
  assert.equal(new TextDecoder().decode(result.files.find(f => f.path === 'a.txt').bytes), 'A');
});
test('new path collision is rejected and identical content is a no-op', async () => {
  const [first, second] = await setup(), loaded = await first.snapshot();
  const proposed = await prepareFiles([file('new.txt','local')]);
  await edit(second,'new.txt','other');
  const current = await first.snapshot();
  assert.throws(() => planWorkspaceChanges(proposed, current, baseline(loaded)), /Working copy changed/);
  assert.equal(planWorkspaceChanges(current.files, current).changes.length, 0);
});
