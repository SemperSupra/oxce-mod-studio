# Source-built preview candidate (build only)

`.github/workflows/source-build-preview.yml` rebuilds the browser preview from
source on free public runners, instead of the retained Actions artifacts the
R8 publisher (`publish-r8-preview.yml`) depends on. It has `contents: read`
only, no Pages or deploy job, and changes nothing live. Deployment and any
newer game content remain separate owner-gated steps.

## Inputs, all in-repo or fetched by exact SHA

| Input | Pin |
|---|---|
| Stock OXCE 8.6.5 | MeridianOXC/OpenXcom `668880bb756852f0734cfe92e438e400080a2f4d` |
| WASM platform adapter | `rdte/browser-runtime/` in this repo (from `6af5a0122602d2ed2816d5b5c05a5111494977a2`; toolchain/SDL pins are SHA tarballs inside the scripts) |
| ModLab overlay | SemperSupra/OpenXcom `e9b79d6ebb76f1a14425f841736ffc874bd13baa`, exactly six files, each Git-blob asserted by `overlay-modlab.py` |
| Runtime host + staging | `rdte/runtime-host/`, `rdte/pages-preview/{stage,probe,transform}.py` in this repo (from `71d5d207aa9e3486e62dc98fba3d8e23b27a1bbe`) |
| Workspace adapter | `rdte/studio-git-transport/src/{index,indexeddb}.mjs` (blobs `6ad61a5d…`, `17210edb…`, from `0c83a0d199aeb46c89c832f983ee1c57a054e15a`) |
| Game content | this repo `84ff64919384049dae8bf1391332442a0e141ce7` — the already-public R8 Signal Frontier snapshot, blob-verified by `prepare-example.py`. No new game content. |

The ModLab re-pin is the one deliberate change from the shipped R8 bytes: the
R8 overlay came from a studio snapshot whose `src/main.cpp` differs from the
canonical OpenXcom commit by three bytes in a comment ("diagnostic use" vs
"the private spike"). The other five blobs are identical. The ModLab WASM is
therefore rebuilt, not copied.

## What a run proves

1. Runtime-host/service-worker unit contracts and staging boundary controls.
2. The game snapshot rebuilds to the R8 oracle exactly: 64 source files,
   99 build files, archive SHA-256 `429a410b…48153`, pipeline exit 3,
   mission source gate `BLOCKED` (diagnostic, never promoted to success).
3. Both engines compile from source (stock + canonical ModLab), each with a
   `corresponding-source.tar.gz` beside the WASM and a hash-closed
   `runtime-engine.json`.
4. Host + content + engines assemble via `package-app.mjs`, stage with a
   full hash inventory (`CLEAN_STATIC_WORKSHOP_STAGE` / `NOT_DEPLOYED`), and
   a receipt (`scripts/source-build-preview.py`) records every pin and hash.
5. Chromium replays the rebuilt stage at the project-page path: stock
   campaign, saves, offline restore, ModLab validation.

Not proven by a run: deployment, complete campaign, human/assistive-technology
acceptance, Firefox/WebKit replay of the rebuilt stage, byte-reproducibility
of the corresponding-source tarballs (plain `tar -czf`; compare content
inventories, not tarball bytes).

## Updating the game snapshot later

A newer snapshot is an owner-approved, positively selected promotion. In that
same reviewed change: update `GAME_COMMIT` in the workflow and the content
pins in `scripts/source-build-preview.py` to the approved candidate's exact
counts/digests/gate, so the fail-closed checks keep meaning something. No
private-repo token belongs in this public workflow.

License note: the engine is GPL-3.0 with corresponding source beside each
WASM. This document states no license for the Studio or game content; that
choice is still the owner's.
