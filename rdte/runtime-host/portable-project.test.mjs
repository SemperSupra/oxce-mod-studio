import test from 'node:test';
import assert from 'node:assert/strict';
import { safePath, prepareFiles, packProject, unpackProject, LIMITS } from './portable-project.mjs';
const f = (path, values = [0, 1, 255]) => ({ path, bytes: Uint8Array.from(values) });
test('preserves binary bytes and sorted paths through a verified round trip', async () => {
  const source = [f('folder/z.bin'), f('a.txt', [])];
  const result = await unpackProject(await packProject(source));
  assert.deepEqual(result.map(x => [x.path, [...x.bytes]]), [['a.txt', []], ['folder/z.bin', [0, 1, 255]]]);
});
test('rejects unsafe and colliding paths', async () => {
  for (const path of ['../x', '/x', 'a//b', 'C:\\x', 'a/CON.txt', 'x.']) assert.throws(() => safePath(path));
  await assert.rejects(prepareFiles([f('A.txt'), f('a.txt')]));
});
test('rejects altered bytes, invalid sizes and unsupported formats', async () => {
  const json = JSON.parse(await packProject([f('a.bin')]));
  json.files[0].base64 = 'AAAA'; await assert.rejects(unpackProject(JSON.stringify(json)), /Integrity/);
  json.files[0].size = LIMITS.bytes + 1; await assert.rejects(unpackProject(JSON.stringify(json)));
  await assert.rejects(unpackProject('{"format":"other","files":[]}'));
});
test('enforces file count and byte limits', async () => {
  await assert.rejects(prepareFiles(Array.from({ length: LIMITS.files + 1 }, (_, i) => f('f' + i))));
  await assert.rejects(prepareFiles([{ path: 'big', bytes: new Uint8Array(LIMITS.bytes + 1) }]));
});
