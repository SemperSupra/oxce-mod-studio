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
`d9f00356aa0e1e18935ca246ac3aa05babf3206b`; every archive member is checked against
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

Native `options.cfg` bytes persist separately for each engine and campaign,
also with expected-hash writes. The selected project master is passed explicitly
at startup. Settings capture, save capture and final native exit are serialized
before another runtime can use the controls. Conflicted settings remain in the
exportable diagnostics. Clean published example updates adopt a new exact Git
baseline atomically; dirty working copies remain intact and cannot run a stale
published build. Working-copy generation resets only on a new commit epoch.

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

Opaque game/source objects are served as `.bin` to prevent HTML-sniffing preview
hosts from injecting page markup into authoring source. The raw source and
generated-content digests remain unchanged. The original engine manifest and
its ordered resource-table hash are retained alongside the canonical sorted
transport hash. Source archives over the static host's per-file limit use
bounded binary parts with a complete-file SHA-256 verified before download;
the complete corresponding source is still available from the app. Optional
source/native downloads are excluded from the gameplay offline cache.

`test/browser-app.mjs` exercises the assembled PWA using the actual measured
stock OXCE package: native campaign/input/save export, real browser audio output,
native volume settings, normal game exit, offline reload and native saved-game
restoration, plus an actual shared-store edit that must refuse the old build.
It preserves screenshots, native saves, PCM, diagnostics and the first failure.
Its static server runs only in the public CI qualification; local interactive QA
uses the platform-provided Sites preview. Read the resulting receipt before
claiming these journeys passed.

The separately authored `test/workshop-browser.py` regression and its workflow
are retained. That bounded gate compares an actual WASM Options screen with a
measured native reference, rejects a main-menu false positive, and checks offline
engine reopening. Its compatible adapter pin is advanced to the qualified clean
adoption API; its independently measured game and image references remain exact.

Emscripten interface references:

- https://emscripten.org/docs/api_reference/module.html
- https://emscripten.org/docs/porting/connecting_cpp_and_javascript/Interacting-with-code.html
- https://emscripten.org/docs/tools_reference/settings_reference.html

## Studio embedded launch v1

Studio requests the mode and an opaque SHA-256 binding of project ID, exact Git origin/revision and full saved source tree. No source bytes or credentials are transferred. Before importing or adopting source, a bound request must match the published manifest. The existing working copy must also match; an existing different revision is preserved. The workshop checks the exact mode again before engine preparation; existing source/build/generation, diagnostic opt-in and audio gesture checks remain. The dedicated MessageChannel acknowledgement is not authentication. Real Chromium regression includes a separate-origin embedding probe, wrong binding refusal, actual stock game menu in the accepted iframe, and the previous main-menu/Options/offline gates. This is not yet a VS Code-hosted frame, cross-context save, native executable, or full-game qualification.
