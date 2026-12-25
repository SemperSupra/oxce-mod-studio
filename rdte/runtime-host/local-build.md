# Local build bundles

The workshop can play a Mod Studio **build bundle** that did not ship with
the site: a ZIP of the `content/` directory written by
`rdte/runtime-host/build-content.mjs`. Playing a local build never changes
the qualified release, its working copy, or its saved games.

## Bundle format

The ZIP root contains exactly two manifests plus content-addressed
payloads — nothing else:

- `source-snapshot.json` — the schema-1 source snapshot manifest
  (`projectId`, `repository`, `commit`, `generation`, `treeSha256`,
  `origin`, `dirty`, and `files[]` with `path`, `sha256`, `size`, `url`).
- `game-build.json` — the `oxce-mod-studio/runtime-content/v0.1` build
  record (source identity, `projectSha256`, `archive`, `pipeline` with
  `exitCode` / `receiptSha256` / `missionSourceGate`, `pipelineReceipt`,
  `contentTreeSha256`, and `files[]`).
- `objects/<sha256>` (or `objects/<sha256>.bin`) — every payload a
  manifest entry or the pipeline receipt addresses by its `url`.

`stage-files.json` is a packaging intermediate and must not be included.
The standalone archive asset named by `game-build.json` is not carried in
the bundle; the pipeline receipt inside the bundle is bound to it by
digest.

## Verification

`rdte/runtime-host/local-build.mjs` (`importLocalBuild`) fails closed.
It rejects a bundle when a root manifest is missing or unexpected, any
payload is missing or differs from its manifest size or SHA-256, an
object is not addressed by its own digest or is not listed by any
manifest, the recomputed source or content tree differs from its
manifest, the project descriptor differs from the built descriptor, the
pipeline receipt bytes do not hash to both `pipelineReceipt.sha256` and
`pipeline.receiptSha256`, or the snapshot and the build disagree about
project, repository, commit, generation or tree. A verified bundle is
materialized into the same inputs the release path feeds
`prepareRuntime`, which re-runs every one of its own checks — including
the mission gate — before any runtime is created. A bundle whose gate is
not `PASS_RUNTIME_UNVERIFIED` or whose pipeline exit code is not 0 takes
the existing development-build (diagnostic) opt-in, unchanged.

The imported snapshot carries `origin: 'local-import'`. It is held in
memory only; it is never adopted into the stored working copy.

## Sources

Slice 1 loads a bundle from:

- a local ZIP file picked in the workshop, and
- a public HTTPS URL (the host must send CORS headers; the page's
  content security policy allows `connect-src https:` for this).

Later slices add provider adapters on the same importer: GitHub and
GitLab (public browsing, plus the player's own private repositories after
browser-only sign-in), then Google Drive and OneDrive. iCloud cannot be
an adapter — Apple offers no third-party web API for a user's iCloud
Drive files — so on Apple devices the file pick above, after downloading
the bundle in the browser, is the supported route.

## Labeling and saves

While a local build is loaded, the player area shows a persistent
"Local build · &lt;projectId&gt; · not the qualified release" label, and
the Local build card shows the verified revision. Local builds get no
offline pack in this slice.

Saved games for a local build live under a save root derived from the
build's content tree (`local.<first 40 hex of contentTreeSha256>`), so
they can never collide with the qualified release's saves or with another
local build's. The saved-games panel follows the active context: it
lists the local build's campaigns while a local build is in play, and
the release's again after a release run. Resume-a-copy stays a
qualified-release operation in this slice.
