# Local files and selective delivery

The toolchain links to a local file packager. Select a folder or individual files, review the inventory, replace or remove files, and save a portable JSON package. Reopen the package to verify its SHA-256 identities. Files remain on the device. The package is limited to 2,000 files and 32 MiB of file data. Folder selection depends on browser support. Individual downloads do not recreate directories.

When opened from a project, the utility can load its local working copy or apply reviewed files in one transaction. Replacements require confirmation and concurrent edits reject the import. Open Studio to review and rebuild. The utility does not interpret game data, install commercial content, or commit to a repository. Keep a separate backup. A browser download prompt is not proof that the file was saved.

The app shell is cached separately from game data. Opening the workspace loads the source snapshot. Selecting a game loads its build and the selected engine. To prepare offline use, select an engine and choose Save selected game for offline use. The worker verifies each selected file against the release manifest. Optional source archives and native downloads are excluded. Browser storage eviction can remove the cache.

Run the portable, timing and service-worker checks with `node --test rdte/runtime-host/{portable-project,performance-trace,offline-pack,workspace-import}.test.mjs`. Loading timings are available in Run details. They measure observed wall time and verified file bytes, not frame rate or real-device performance certification. Browser matrix qualification remains necessary.
