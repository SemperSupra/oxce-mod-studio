# Source-built preview

`.github/workflows/source-build-preview.yml` rebuilds the browser preview from
source on free public runners, instead of the retained Actions artifacts the
R8 publisher (`publish-r8-preview.yml`, kept unchanged as the rollback path)
depends on. Pull-request runs only build and replay (`contents: read`). A
successful `main` push is promoted by the separate `promote-verified-preview`
workflow, which verifies the stage, deploys to Pages and reads back the live
bytes. A manual `workflow_dispatch` with `deploy=true` from `main` is also
supported.

## Inputs, all in-repo or fetched by exact SHA

| Input | Pin |
|---|---|
| Stock OXCE 8.6.5 | MeridianOXC/OpenXcom `668880bb756852f0734cfe92e438e400080a2f4d` |
| WASM platform adapter | `rdte/browser-runtime/` in this repo (from `6af5a0122602d2ed2816d5b5c05a5111494977a2`; toolchain/SDL pins are SHA tarballs inside the scripts) |
| ModLab overlay | SemperSupra/OpenXcom `e9b79d6ebb76f1a14425f841736ffc874bd13baa`, exactly six files, each Git-blob asserted by `overlay-modlab.py` |
| Runtime host + staging | `rdte/runtime-host/`, `rdte/pages-preview/{stage,probe,transform}.py` in this repo (from `71d5d207aa9e3486e62dc98fba3d8e23b27a1bbe`) |
| Workspace adapter | `rdte/studio-git-transport/src/{index,indexeddb}.mjs` (blobs `6ad61a5d…`, `17210edb…`, from `0c83a0d199aeb46c89c832f983ee1c57a054e15a`) |
| Game content | `signal-frontier/` in this repo — the 137-file chapters I–IV snapshot and strategic-profile prototype, hash-pinned in `signal-frontier.snapshot.json` (tree `62e6fda8e34dae8828872263a9b2ae87a42a8191a92411f990464e081f1954dc`) and verified file-for-file before building. No token enters the build. |

The ModLab re-pin is the one deliberate change from the shipped R8 bytes: the
R8 overlay came from a studio snapshot whose `src/main.cpp` differs from the
canonical OpenXcom commit by three bytes in a comment ("diagnostic use" vs
"the private spike"). The other five blobs are identical. The ModLab WASM is
therefore rebuilt, not copied.

## What a run proves

1. Runtime-host/service-worker unit contracts and staging boundary controls.
2. The game snapshot rebuilds to the pinned candidate exactly: 137 source
   files, 155 build files, archive SHA-256 `1b76d0f2e000c17ac7f3ec9e22ee7ee7f3d68b86b75341241d20d05a432560ee` (12,354,253 B),
   content tree `cdc071a1ff75eef9edb508f31d5bc38a562a6c48507c2d0a1e744c3efc3a015d`, pipeline exit 0, mission source gate
   `PASS_RUNTIME_UNVERIFIED`, packaged without diagnostic opt-in. The receipt
   also cross-joins content and engine identities into the staged inventory.
3. Both engines compile from source (stock + canonical ModLab), each with a
   `corresponding-source.tar.gz` beside the WASM and a hash-closed
   `runtime-engine.json`.
4. Host + content + engines assemble via `package-app.mjs`, stage with a
   full hash inventory (`CLEAN_STATIC_WORKSHOP_STAGE` / `NOT_DEPLOYED`), and
   a receipt (`scripts/source-build-preview.py`) records every pin and hash.
5. Chromium replays the rebuilt stage at the project-page path, with no
   diagnostic opt-in (notice hidden, box unchecked): stock campaign, saves,
   offline restore, ModLab validation.
6. On a manual `deploy=true` dispatch from `main` only: Pages deployment of
   that run's stage, then 9 live readback probes (root, preview, release,
   precache, service worker, both WASM, both source descriptors) against the
   exact deployed bytes.

Not proven by a build run: deployment (only a dispatch deploy run proves
that, via its readbacks), complete campaign, independently driven tactical
play, native builds, balance, audio acceptance, human/assistive-technology
acceptance, Firefox/WebKit replay of this stage, byte-reproducibility of the
WASM/corresponding-source tarballs across runs (functional, not byte,
convergence; content pins are exact every run). `release.json` still says
`browserExecution: NOT_RUN` because it is written at packaging time; browser
proof is the replay evidence artifact.

## Updating the game snapshot later

A newer snapshot is an owner-approved, positively selected promotion. In that
same reviewed change: replace `signal-frontier/` and
`signal-frontier.snapshot.json`, and update the content pins in
`scripts/source-build-preview.py` to the approved candidate's exact
counts/digests/gate, so the fail-closed checks keep meaning something. The
content commit recorded in the build is the public checkout that contained
the snapshot (PR head, or `main`); the tree hash is the content identity. No
private-repo token belongs in this public workflow.

Licensing: the OXCE engine is GPL-3.0 and each WASM has its complete
corresponding source beside it. The Signal Frontier snapshot records the
owner-adopted code/content split: snapshot code is Apache-2.0 and creative
game content is CC BY 4.0, attributed to SemperSupra contributors. The
Signal Frontier name and logos are excluded. The exact license texts and
scope are in the [distribution licensing record](https://github.com/SemperSupra/oxce-mods/blob/main/LICENSING.md).
Third-party assets retain their own notices; proprietary commercial X-COM
data is excluded.
