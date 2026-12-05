import { openRepository, openStoredRepository, adoptCleanRepositorySnapshot, sha256 } from '../src/index.mjs';
import { openIndexedStore } from '../src/indexeddb.mjs';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const encode = value => new TextEncoder().encode(value);
async function refuses(action, code = 'SOURCE_CONFLICT') {
  try { await action(); } catch (error) { check(!code || error.code === code, 'Wrong adoption refusal: ' + error); return; }
  throw new Error('Unsafe repository adoption unexpectedly succeeded');
}

// Real IndexedDB and separate connections. Revision strings and tiny YAML here
// are explicit storage controls, not evidence of a Git fetch or playable rules.
export async function exerciseCleanAdoption() {
  const database = 'oxce-adoption-qa-' + crypto.randomUUID();
  const first = await openIndexedStore(database), second = await openIndexedStore(database);
  const repository = 'https://github.com/Example/Repository', projectId = 'adoption-qa';
  const oldCommit = '1'.repeat(40), newCommit = '2'.repeat(40), laterCommit = '3'.repeat(40);
  const path = 'Ruleset/control.rul', original = encode('items: []\n'), edited = encode('items: [] # local edit\n');
  const next = encode('items: [] # new baseline\n'), originalHash = await sha256(original), nextHash = await sha256(next);
  const files = bytes => [{ path, bytes }];
  try {
    const workspace = await openRepository({ store: first, projectId, repository, commit: oldCommit, files: files(original), origin: 'storage-control' });
    const other = await openStoredRepository({ store: second, projectId });
    const saveBytes = encode('Opaque persisted save control, not an engine save.');
    const save = await workspace.writeSave('signal-frontier', 'control.sav', saveBytes, { expectedSha256: null });
    await workspace.writeFile(path, edited, { expectedSha256: originalHash });
    await refuses(() => adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: newCommit,
      files: files(next), expectedCommit: oldCommit, expectedGeneration: 1 }));
    check(await sha256(await workspace.readFile(path)) === await sha256(edited), 'Dirty refusal erased source');
    await workspace.writeFile(path, original, { expectedSha256: await sha256(edited) });
    check((await workspace.snapshot()).generation === 2 && !(await workspace.snapshot()).dirty, 'Clean restored setup differs');
    await refuses(() => adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: newCommit,
      files: files(next), expectedCommit: oldCommit, expectedGeneration: 0 }));
    await refuses(() => adoptCleanRepositorySnapshot({ store: first, projectId, repository: 'https://github.com/Other/Repository', commit: newCommit,
      files: files(next), expectedCommit: oldCommit, expectedGeneration: 2 }));
    await refuses(() => adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: newCommit,
      files: [{ path, bytes: next, baseBlobSha1: '0'.repeat(40) }], expectedCommit: oldCommit, expectedGeneration: 2 }), null);
    check((await workspace.snapshot()).commit === oldCommit, 'Rejected input changed revision');
    const adopted = await adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: newCommit,
      files: files(next), expectedCommit: oldCommit, expectedGeneration: 2 });
    let snapshot = await adopted.snapshot();
    check(snapshot.commit === newCommit && snapshot.generation === 0 && !snapshot.dirty, 'New commit did not start a clean generation-zero epoch');
    check(snapshot.files[0].sha256 === nextHash && (await adopted.changes()).length === 0, 'New bytes were not the clean baseline');
    check((await adopted.readSave('signal-frontier', 'control.sav')).sha256 === save.sha256, 'Adoption changed saved state');
    snapshot.files[0].bytes.fill(99);
    check(await sha256(await adopted.readFile(path)) === nextHash, 'Adoption exposed mutable storage');
    await adopted.writeFile(path, edited, { expectedSha256: nextHash });
    const dirty = await adopted.snapshot();
    await adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: newCommit,
      files: files(next), expectedCommit: newCommit, expectedGeneration: dirty.generation });
    snapshot = await adopted.snapshot();
    check(snapshot.generation === dirty.generation && snapshot.treeSha256 === dirty.treeSha256 && snapshot.dirty, 'Same-commit no-op changed local edits or generation');
    await refuses(() => adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: newCommit,
      files: files(original), expectedCommit: newCommit, expectedGeneration: dirty.generation }));
    await adopted.writeFile(path, next, { expectedSha256: await sha256(edited) });
    await adopted.deleteFile(path, { expectedSha256: nextHash });
    const deleted = await adopted.snapshot();
    await refuses(() => adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: laterCommit,
      files: files(original), expectedCommit: newCommit, expectedGeneration: deleted.generation }));
    await adopted.writeFile(path, next, { expectedSha256: null });

    // Pause preparation before the actual transaction, then let another actor edit.
    const beforeConcurrent = await adopted.snapshot(); let release, reached;
    const gate = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { reached = resolve; });
    const paused = { ...first, async updateSource(key, change) { reached(); await gate; return first.updateSource(key, change); } };
    const advancing = adoptCleanRepositorySnapshot({ store: paused, projectId, repository, commit: laterCommit,
      files: files(original), expectedCommit: newCommit, expectedGeneration: beforeConcurrent.generation });
    await ready;
    await other.writeFile(path, edited, { expectedSha256: nextHash });
    release(); await refuses(() => advancing);
    check(await sha256(await adopted.readFile(path)) === await sha256(edited), 'Concurrent edit was overwritten');
    await adopted.writeFile(path, next, { expectedSha256: await sha256(edited) });
    const raceBase = await adopted.snapshot();
    const race = await Promise.allSettled([
      adoptCleanRepositorySnapshot({ store: first, projectId, repository, commit: laterCommit, files: files(original), expectedCommit: newCommit, expectedGeneration: raceBase.generation }),
      adoptCleanRepositorySnapshot({ store: second, projectId, repository, commit: '4'.repeat(40), files: files(edited), expectedCommit: newCommit, expectedGeneration: raceBase.generation }),
    ]);
    check(race.filter(result => result.status === 'fulfilled').length === 1, 'Two adoptions both replaced the same prior epoch');
    check(race.filter(result => result.status === 'rejected' && result.reason.code === 'SOURCE_CONFLICT').length === 1, 'Stale adoption was not refused');
    const winner = await adopted.snapshot();
    check(winner.generation === 0 && !winner.dirty, 'Winning adoption epoch is wrong');
    check((await adopted.readSave('signal-frontier', 'control.sav')).sha256 === save.sha256, 'Concurrent adoption changed saved state');
    return { status: 'pass', scope: 'REAL_INDEXEDDB_CLEAN_REPOSITORY_ADOPTION', incomingBlobChecked: true,
      staleIdentityAndGenerationRefused: true, dirtyAndDeletedAdvanceRefused: true, concurrentEditPreserved: true,
      twoAdoptersExactlyOneWinner: true, newCommitGenerationZero: true, sameCommitPreservesGenerationAndEdits: true,
      sameCommitDifferentBaselineRefused: true, detachedSnapshots: true, savedStatePreserved: true,
      revisionIdentity: 'explicit-storage-control', liveCanonicalGit: 'NOT_RUN', engineExecution: 'NOT_RUN' };
  } finally { first.close(); second.close(); }
}
