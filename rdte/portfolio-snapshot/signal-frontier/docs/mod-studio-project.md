# Signal Frontier as a Mod Studio project

Signal Frontier is an original example game for the OXCE tool suite. It uses
resources distributed with the stock engine and project-authored material.
Original retail X-COM game data is not a dependency.

Open the repository root containing `modstudio.project.json`. The descriptor
identifies source roots and the reproducible game artifact. The host resolves
the actual Git origin and checkout commit; neither private repository URLs nor
self-referential commit hashes are embedded in the portable project file.

## One source project, four runtime targets

Stock/native, stock/web, ModLab/native and ModLab/web consume the same staged
game layout. A target declares its own runtime build identity and qualification
results. Listing a target here is not a claim that its build or gameplay has
passed. Engine instrumentation belongs to ModLab, not to the game repository.

The engine remains responsible for loading rules, resolving resources and
interpreting gameplay. Studio and the launch adapters transport files and
identify their revision; they do not implement another rules merger.

## Source and generated content

Authoritative mod source remains under `user/mods/signal-frontier`. Generator
source remains under `cmd`, `pkg/oxceasset` and the named `tools` directories.
The existing source pipeline writes a new output directory outside the project:

```sh
python3 scripts/qualify-signal-frontier-source.py --out /path/to/new-build-output
```

It produces `signal-frontier-source.zip`, `pipeline-receipt.json` and
`candidate.sha256`. The launcher verifies the artifact and records the source
snapshot identity together with the artifact hash. A working-copy edit makes
the previous build stale until the applicable build is rerun and rebound.

The raw display rules include a planet placeholder which the pipeline replaces
in the staged output. Therefore raw rule files must not simply be copied over
an older staged package. The project descriptor maps the complete staged
`data/SF_ORIGINAL` and `user/mods/signal-frontier` roots into each runtime.

Engine-distributed `data/common` and `data/standard` come from the selected
engine build. They are distinct from the project-authored resource root.

The descriptor is data, not permission to execute a repository's build script.
Build execution uses the host's existing trusted-workspace mechanism and a
declared executor. A browser working copy alone does not establish that the
Python/Go/Node generation pipeline can run in that browser.

## Saves and debugging

Saves, runtime configuration and debug output are stored outside source files.
Stock and ModLab can intentionally open the same selected save ID in the
project's save namespace. Each run records the selected engine, source
snapshot, artifact and save identities. Concurrent tools must refuse stale
source writes and must not silently overwrite an active session's saves.

Git fetch/commit/push, browser working-copy persistence, staged game generation,
runtime execution and end-to-end editing are separate observable operations.
Tests must prove each operation they claim; importing a snapshot is not a live
Git synchronization test.

## Current acceptance boundary

The source pipeline still returns diagnostic exit status 3 while the first
tactical mission source gate is blocked. Its output supports the existing
bounded native development checks; it is not a completed playable release.
The project descriptor does not alter that gate or qualify an untested target.
