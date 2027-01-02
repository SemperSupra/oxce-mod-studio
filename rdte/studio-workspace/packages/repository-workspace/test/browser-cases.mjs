import { openRepository, openStoredRepository, sha256 } from '../src/index.mjs';
import { openIndexedStore } from '../src/indexeddb.mjs';
import { repositoryPortClient, serveRepositoryPort } from '../src/bridge.mjs';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const encode = value => new TextEncoder().encode(value);
async function refuses(action, code) {
  try { await action(); } catch (error) { check(!code || error.code === code, 'Wrong refusal kind: ' + error); return; }
  throw new Error('Operation unexpectedly succeeded');
}

// Uses the host's real IndexedDB and two independent connections, never an in-memory imitation.
export async function exerciseRepository(bytes) {
  const database = 'oxce-repository-qa-' + crypto.randomUUID();
  let first = await openIndexedStore(database), second = await openIndexedStore(database);
  const path = 'Ruleset/10-core.rul', originalHash = await sha256(bytes);
  const workspace = await openRepository({ store: first, projectId: 'sf-browser-qa',
    repository: 'https://github.com/SemperSupra/oxce-mod-studio',
    commit: '1df4de768002db893b17845d65c8e0de5c08c9d8', files: [{ path, bytes }],
    origin: 'already-public-fixture-snapshot' });
  const other = await openStoredRepository({ store: second, projectId: 'sf-browser-qa' });
  const baseline = await workspace.snapshot();
  check(await sha256(await workspace.readFile(path)) === originalHash, 'Initial source differs');
  baseline.files[0].bytes[0] ^= 0xff;
  check(await sha256(await workspace.readFile(path)) === originalHash, 'Snapshot leaked mutable source storage');
  const candidates = [encode(new TextDecoder().decode(bytes) + '# actor A\n'), encode(new TextDecoder().decode(bytes) + '# actor B\n')];
  const race = await Promise.allSettled([
    workspace.writeFile(path, candidates[0], { expectedSha256: originalHash }),
    other.writeFile(path, candidates[1], { expectedSha256: originalHash }),
  ]);
  check(race.filter(result => result.status === 'fulfilled').length === 1, 'Source race must admit exactly one writer');
  check(race.filter(result => result.status === 'rejected' && result.reason.code === 'SOURCE_CONFLICT').length === 1, 'Stale source writer was not refused');
  const winning = await workspace.snapshot();
  check(winning.generation === 1 && winning.dirty, 'Source race generation is wrong');
  first.close(); second.close();
  first = await openIndexedStore(database); second = await openIndexedStore(database);
  const persisted = await openStoredRepository({ store: first, projectId: 'sf-browser-qa' });
  const persistedOther = await openStoredRepository({ store: second, projectId: 'sf-browser-qa' });
  check((await persisted.snapshot()).treeSha256 === winning.treeSha256, 'Source did not survive connection close/reopen');
  const initialSave = encode('Opaque save-storage control; not an engine save.');
  const save = await persisted.writeSave('signal-frontier', 'qa-save.bin', initialSave, { expectedSha256: null });
  const saves = await Promise.allSettled([
    persisted.writeSave('signal-frontier', 'qa-save.bin', encode('save actor A'), { expectedSha256: save.sha256 }),
    persistedOther.writeSave('signal-frontier', 'qa-save.bin', encode('save actor B'), { expectedSha256: save.sha256 }),
  ]);
  check(saves.filter(result => result.status === 'fulfilled').length === 1, 'Save race must admit exactly one session');
  check(saves.filter(result => result.status === 'rejected' && result.reason.code === 'SOURCE_CONFLICT').length === 1, 'Stale save session was not refused');
  const readSave = await persisted.readSave('signal-frontier', 'qa-save.bin'), savedHash = readSave.sha256;
  readSave.bytes[0] ^= 0xff;
  check(await sha256((await persisted.readSave('signal-frontier', 'qa-save.bin')).bytes) === savedHash, 'Read save leaked mutable stored bytes');
  check((await persisted.listSaves('signal-frontier')).length === 1, 'Save listing is wrong');
  check((await persisted.listSaves('other-profile')).length === 0, 'Save namespaces leaked into each other');
  check((await persisted.snapshot()).generation === winning.generation, 'Saving state modified source generation');
  await refuses(() => persisted.writeSave('signal-frontier', 'qa-save.bin', encode('no precondition')));
  await refuses(() => persisted.writeFile('../escape.rul', bytes, { expectedSha256: null }));
  await refuses(() => persisted.writeFile('ruleset/10-core.rul', bytes, { expectedSha256: null }));
  await persisted.writeFile(path, bytes, { expectedSha256: winning.files[0].sha256 });
  await persisted.deleteFile(path, { expectedSha256: originalHash });
  await persisted.writeFile(path, bytes, { expectedSha256: null });
  check(!(await persisted.snapshot()).dirty && (await persisted.changes()).length === 0, 'Delete/recreate did not restore the baseline');
  const channel = new MessageChannel(), server = serveRepositoryPort(channel.port1, persisted), client = repositoryPortClient(channel.port2);
  const transferred = await client.snapshot();
  check(transferred.files[0].bytes instanceof Uint8Array && await sha256(transferred.files[0].bytes) === originalHash, 'MessagePort source transfer differs');
  check((await client.listSaves('signal-frontier'))[0].sha256 === savedHash, 'Save metadata transport differs');
  client.close(); server.close(); second.close();
  return { workspace: persisted, store: first, database, path,
    receipt: { realIndexedDB: true, sourceCasTwoActors: true, saveCasTwoActors: true,
      persistentReopen: true, detachedSnapshotsAndReads: true, sourceSaveSeparation: true,
      exactRestoration: true, messagePortBytes: true, opaqueSaveBytesOnly: true,
      liveCanonicalPrivateGit: 'NOT_RUN', nativeGameplay: 'NOT_RUN' } };
}
