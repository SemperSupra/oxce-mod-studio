# Browser runtime host and source-bound content

This package transports a Mod Studio project into the actual stock OXCE or
ModLab WebAssembly runtime. It does not interpret OXCE rules, generate a
substitute game, or include retail X-COM resources.

`runtime-host.mjs` accepts a verified repository snapshot, the output of the
project's existing source pipeline, and a separately identified engine build.
It checks file hashes, the source-to-build binding, the engine version and
resource roots before writing the Emscripten filesystem. Source, generated
runtime data, saves, configuration and diagnostics remain separate. Changed
source requires a new bound build; raw source never overwrites generated
display rules from an older artifact.

## Content build

`build-content.mjs` runs the existing project pipeline only in an explicitly
trusted executor. Supply a repository-relative source-file list from the
actual checkout, exact origin and commit, and a new output directory outside
source. For edited working copies, also supply `--snapshot-identity` with the
exported Studio snapshot metadata; its generation, dirty flag and exact source
tree are preserved and checked against the actual input. An immutable checkout
starts at generation zero. It snapshots source before and after generation and refuses a changed
working copy. Execution uses a fresh materialization of exactly those verified
source files, so an unlisted file in the caller's checkout cannot enter a
globbing generator without entering the source identity. `package-stage.py` verifies the pipeline's archive hash, member
CRC, member count, paths and mappings before exposing immutable objects for
browser fetches. The web manifests bind the actual snapshot, descriptor,
pipeline receipt, original staged archive and projected file tree.

The public experiment obtains the already-public Signal Frontier project at
`af3f9ec846c5745f756ae6041ba5977e4116411d`; every archive member is checked against
its Git blob identity. The build remains diagnostic exit **3** with mission
source gate **BLOCKED**. Packaging preserves that result. The host refuses such
content unless a caller explicitly selects diagnostic use.

An imported source snapshot is not Git fetch/commit/push. This build executor
is not a claim that the Python/Go/Node generators run in a browser. Those
operations need their own real host connection and acceptance evidence.

## Engine interface

The engine factory exports `FS`, `ENV` and `callMain`, uses `noInitialRun`, and
supports `preRun`, `onExit` and `onAbort`. `loadEngineFactory` hashes and imports
the actual standalone factory module. An unverified function cannot supply a
measured factory identity. The host mounts the complete staged game plus the
selected engine's `data/common` and `data/standard` before startup.
ModLab observer environment variables are set before its first observer lookup.
The initial `callMain` return under Asyncify is not program completion; only
the actual exit/abort callback ends a session. Call `start()` from a user
gesture after the factory is ready so browser audio can start.

Save files use the selected project save ID, outside mod source. The host
captures actual native `.sav`/`.asav` bytes without modifying their contents.
The persistence adapter must apply compare-and-swap writes against the selected
save's previous hash. It must not silently overwrite another active session.
The engine is the authority for save compatibility and rule interpretation.

A ModLab exit code alone is insufficient debug evidence. The captured trace
must be readable, have the selected correlation ID and contiguous sequence,
and contain complete successful engine-load phase boundaries. Neither a
successful load nor a complete trace establishes tactical gameplay or fun.

## Evidence boundary

The Node contract tests exercise integrity, stale-build refusal, state
isolation and Asyncify lifecycle handling. Their filesystem/factory test
doubles are explicitly **not engine evidence**. The public content job runs
the real existing game generator and verifies its actual generated data.
Browser engine execution, audio, input, saves across reload, PWA installation
and desktop/browser parity must be qualified on their real targets.

## Static application assembly

`package-app.mjs CONFIG_JSON` assembles an actual engine artifact, the bound
content directory and the qualified repository workspace adapter into the
browser application. It refuses to create a release without a real engine
manifest and executable. Its JSON configuration names `contentDirectory`,
`workspaceAdapterDirectory` (containing `index.mjs` and `indexeddb.mjs`),
`engineDirectories`, and a new `outputDirectory`. Diagnostic content additionally
requires `allowDiagnostic: true`. An optional `studioDirectory` must be a
redistributable, separately qualified browser Studio build; Microsoft test
distributions are not repackaged here.

The app loads actual WASM bytes after a source/build integrity check and starts
the engine from a separate user gesture. Native save files are kept in the
shared IndexedDB store with atomic stale-write refusal, and can be imported or
exported without rewriting their contents. An active session keeps its frozen
source revision while Studio edits the working copy. A later launch requires
the corresponding rebuilt artifact.

The service worker caches only the exact static release allowlist and verifies
every entry's size and digest. Its installed release identity is compiled into
the worker, so activation cannot accidentally select a newer, uninstalled
release. It does not cache authentication/API requests or force an update over
an active game. An app package or successful cache installation is not itself
gameplay, audio, authenticated Git, or full PWA acceptance evidence.

Emscripten interface references:

- https://emscripten.org/docs/api_reference/module.html
- https://emscripten.org/docs/porting/connecting_cpp_and_javascript/Interacting-with-code.html
- https://emscripten.org/docs/tools_reference/settings_reference.html

## Actual packaged workshop regression

The compiled stock WASM contains SDL's `#canvas` target selector. The workshop uses that exact ID for the physical game canvas and all its JS references. The public browser integration job consumes previously measured public engine/content artifacts and the exact independently qualified Studio adapter, checks their manifest digests, assembles the actual launcher, then exercises the real engine menu, pointer navigation and offline reopening. The input package is still diagnostic and its earlier natural-exit failure remains open. This test is intentionally not a tactical, campaign, ModLab, Git-authentication, perceptual-audio, or release acceptance claim.

### Engine resource identity interoperation

Schema 1 engine packages hash resource pairs in producer manifest order (Python Path component ordering), while runtime source/resource snapshots use UTF-16 lexical path order. The packager verifies the original producer digest against the measured files in its declared order, retains the original manifest and its hash, and separately derives the canonical runtime resource-tree digest. A changed declaration, file, producer hash or unsupported schema is rejected. This is a format-boundary correction, not a bypass of resource verification or game-source qualification.
