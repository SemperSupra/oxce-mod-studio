import test from 'node:test';
import assert from 'node:assert/strict';
import { RepositoryWorkspace, sha256 } from '../studio-git-transport/src/index.mjs';
const bytes = s => new TextEncoder().encode(s);
async function fixture() {
  const b = bytes('old'), hash = await sha256(b);
  let source = { generation: 0, deleted: [], files: [{ path: 'a.txt', bytes: b, sha256: hash,
    baseSha256: hash, baseBlobSha1: null, version: 0 }] };
  const store = { async updateSource(id, update) { const next = update(source); source = next; return next; } };
  return { workspace: new RepositoryWorkspace(store, 'test'), get: () => source, hash };
}
test('reviewed files apply atomically with one generation change', async () => {
  const f = await fixture();
  await f.workspace.writeFiles([{ path: 'a.txt', bytes: bytes('new'), expectedSha256: f.hash },
    { path: 'folder/b.txt', bytes: bytes('new file'), expectedSha256: null }]);
  assert.equal(f.get().generation, 1); assert.equal(f.get().files.length, 2);
  assert.equal(f.get().files[0].baseSha256, f.hash);
});
test('a stale or colliding path leaves the entire working copy unchanged', async () => {
  const f = await fixture(), before = f.get();
  await assert.rejects(f.workspace.writeFiles([{ path: 'b.txt', bytes: bytes('b'), expectedSha256: null },
    { path: 'a.txt', bytes: bytes('new'), expectedSha256: null }]), /Source changed/);
  assert.equal(f.get(), before);
  await assert.rejects(f.workspace.writeFiles([{ path: 'A.TXT', bytes: bytes('x'), expectedSha256: null }]), /collision/);
  assert.equal(f.get(), before);
});
