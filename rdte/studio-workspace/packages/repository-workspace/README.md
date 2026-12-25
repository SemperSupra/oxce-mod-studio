# Shared repository working copy

This module carries ordinary source bytes and an exact host-supplied Git revision between Mod Studio and the application host. It does not interpret OXCE rules or turn authoring source into a runnable game. Signal Frontier's project descriptor and existing source pipeline determine the staged runtime artifact; the application must bind that artifact's receipt to the source snapshot hash.

## Browser storage API

Import `openIndexedStore` from `src/indexeddb.mjs` and `openRepository` or `openStoredRepository` from `src/index.mjs`.

```js
const store = await openIndexedStore('oxce-working-copies-v1');
const workspace = await openRepository({
  store, projectId, repository, commit,
  files: [{ path: 'Ruleset/example.rul', bytes, baseBlobSha1 }],
});
const snapshot = await workspace.snapshot();
```

The host supplies the actual repository HTTPS URL and exact commit. No repository credential is accepted or stored here. Optional `baseBlobSha1` verifies each imported Git blob's bytes. This working copy is an import/persistence adapter; Git fetch, commit and push remain with the host's Git provider. Importing the public qualification fixture does not establish access to a private canonical repository.

`snapshot()` returns `{schema, projectId, repository, commit, generation, treeSha256, origin, gitOperations, dirty, files}`. Files contain `{path, sha256, baseBlobSha1, bytes: Uint8Array}`. Snapshots are detached copies of one atomic IndexedDB source record. Their byte arrays can be transferred by structured cloning. A caller that changes a snapshot must recompute its identity rather than reuse the prior hash. The snapshot is source input, not a staged runtime package.

`readFile(path)` returns detached bytes. `writeFile(path, bytes, {expectedSha256})` atomically rejects a stale hash; explicit `null` creates a new file. `deleteFile` and `renameFile` require the prior hash. `listFiles()` returns file metadata, and `changes()` describes differences from imported bytes. The bounded working copy allows at most 4096 files and 128 MiB of source bytes, with conservative portable paths and collision checks.

## Saved state

Saved games, runtime configuration and diagnostics are outside source records. Select an explicit namespace and save ID:

```js
await workspace.writeSave(namespace, saveId, bytes, { expectedSha256: null });
const saved = await workspace.readSave(namespace, saveId);
await workspace.writeSave(namespace, saveId, nextBytes, { expectedSha256: saved.sha256 });
const choices = await workspace.listSaves(namespace);
```

Two sessions writing against the same prior save hash cannot silently replace each other's state. Save operations do not alter source generation. Namespace selection allows the same save to be deliberately used by stock OXCE and ModLab; the application remains responsible for target/save compatibility and active-session selection.

## VS Code and host transport

The existing Studio extension exports `repositoryApiVersion: 1`, `createRepositoryHost(options)`, `nativeGitIdentity(rootUri)` and `registerWorkingCopy(workspace, options)`. The host adapter uses `vscode.workspace.fs`, so it can work with an existing native or virtual repository provider. Native Git revision lookup uses the official serialized Git state command across extension hosts. Other hosts supply their own revision lookup. Unsaved documents must be saved before source projection/write-back. Native/provider write-back is optimistic with expected-byte checks and readback; VS Code's generic filesystem API does not provide an atomic operation against external processes.

The imported working-copy provider supports reading, creating, updating, deleting and renaming individual files. It supplies change notifications. Empty directories are temporary; recursive directory operations are outside this first adapter. Full Git/source-control operations remain available through the canonical workspace's existing provider.

`src/bridge.mjs` exposes `serveRepositoryPort`, `repositoryPortClient`, `acceptSameOriginRepository` and `connectSameOriginRepository`. Window attachment requires an explicit same-origin peer and a fresh session capability. It transports only bounded repository/state operations, without an authentication-token or arbitrary-command endpoint.

`test/browser-cases.mjs` exercises real IndexedDB connections, competing source/save writers, close/reopen persistence, detached data, exact restoration and MessagePort byte transfer. The host workflow additionally exercises the packaged extension and YAML provider in actual browser and native VS Code hosts. Result receipts state which hosts and operations actually ran.
