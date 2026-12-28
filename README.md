# OXCE Mod Studio — public preview

> **Provenance:** Original software by the SemperSupra contributors — Apache-2.0. A mod-authoring studio that works with OXCE; the engine itself is upstream's (see Provenance in the engine repo).
> Unofficial fan project — not affiliated with or endorsed by the OpenXcom or OXCE projects.

Public release repository for OXCE Mod Studio and the Signal Frontier
development preview.

**Play the preview:** https://sempersupra.github.io/oxce-mod-studio/

Signal Frontier is an original standalone game for the OpenXcom Extended
(OXCE) engine. It contains no commercial UFO Defense or TFTD data and needs
none. The preview runs the actual stock OXCE engine, and a ModLab
observer/diagnostic build, as WebAssembly in your browser; saves stay in your
browser and can be exported.

![Screenshot: the Signal Frontier workshop page, with the Play path for the browser preview visible in the first tool card.](docs/images/workshop.png)

## Start here: play

1. Open the [browser preview](https://sempersupra.github.io/oxce-mod-studio/preview/).
2. Choose **Play** under **Signal Frontier** for the stock engine. On first launch,
   the browser downloads and verifies the game build and engine.
   Keep the tab open while the progress indicator runs. When the game is ready,
   choose **Start game & audio**. Browsers require this click before allowing
   game audio and input.

When you want to do more, open the relevant section:

<details>
<summary>Save progress and make a backup</summary>

Save from the game menu or press **F5**. Saves and engine settings stay in this
browser profile. **Export saved games** backs up `.sav` and `.asav` files;
engine settings are not included. **Import a save** accepts an exported save
file.

</details>

<details>
<summary>Prepare this browser for offline play</summary>

Choose an engine in **Offline game**, then select **Save selected game for
offline use**. Browser storage can be evicted, so keep an exported save backup.

</details>

<details>
<summary>Inspect or validate a game</summary>

Choose **Play & inspect** under **ModLab** to see load and resource diagnostics,
or **Validate** to run its validation mode. ModLab is an observer/diagnostic
build; OXCE remains the stock engine used by the Play path.

</details>

<details>
<summary>Open or package local project files</summary>

Use **Package or reopen local project files** in the workshop. It creates or
reopens a portable project package, separate from the in-browser game save
backup.

</details>

## Scope — read this first

This is a **chapters I–IV development preview**, not a finished game. The
current tester offering is the browser preview only; the Studio desktop app
and VSCode/VSIX experience are not included or qualified in this deployment.

- The game source pipeline passes its mission source gate
  (`PASS_RUNTIME_UNVERIFIED`). The build workflow replays the strategic path
  of each rebuilt stage in Chromium on the stock WASM engine before any
  deployment can happen.
- Not yet qualified: the complete campaign, native desktop builds,
  independently driven tactical play, balance, audio acceptance, and
  assistive-technology/human acceptance. The release record
  (`preview/release.json`) states the exact qualification; trust it over any
  summary, including this one. That record is written at packaging time, so
  its packaging-time `browserExecution` value can predate the workflow's
  Chromium replay, whose evidence is the run's `source-build-evidence`
  artifact. The current exact-main source build and replay are recorded in
  [run 52337968619](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52337968619).
  Its Pages promotion and live-byte readback are recorded in
  [run 52344554851](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52344554851).

<details>
<summary>Exact build pins</summary>

| Input | Pin |
|---|---|
| Stock OXCE 8.6.5 | `668880bb756852f0734cfe92e438e400080a2f4d` (MeridianOXC/OpenXcom) |
| ModLab overlay | `e9b79d6ebb76f1a14425f841736ffc874bd13baa` (SemperSupra/OpenXcom, six files) |
| Signal Frontier snapshot | `signal-frontier/` in this repository, hash-pinned in `signal-frontier.snapshot.json`; the deployed snapshot and archive pins are recorded in the [live release metadata](https://sempersupra.github.io/oxce-mod-studio/preview/release.json) |
| WASM adapter / runtime host | in this repository at `rdte/browser-runtime/` and `rdte/runtime-host/`; SDL and Emscripten inputs pinned by SHA in the build scripts |

</details>

<details>
<summary>Rebuild from source</summary>

The preview is built from source in this repository by
`.github/workflows/source-build-preview.yml` on public runners: pinned stock
engine and ModLab overlay, platform-only WASM adapter, the Signal Frontier
snapshot staged by its own generators
(`scripts/qualify-signal-frontier-source.py` in the snapshot — needs Go,
Python 3, Node; no network for the game build itself), and the runtime host
packaging, with fail-closed hash verification at each step. Deleting every
Actions artifact loses nothing needed to rebuild. A successful `main` push
build triggers the separate **Promote verified OXCE preview** workflow, which
checks the exact staged bytes, deploys to Pages, and verifies the live bytes.
A manual dispatch from `main` with `deploy=true` is also supported. Pull
request builds cannot deploy.

</details>

## Licenses and notices

- The OXCE engine is **GPL-3.0**. The complete corresponding source for each
  WebAssembly build — engine, adapter, SDL libraries, and Emscripten ports,
  with their license and notice files — is downloadable from the preview
  ("OXCE source" / "ModLab source") and hash-pinned in
  `preview/release.json`.
- Some runtime-host files carry their own SPDX headers
  (`GPL-3.0-or-later`, `Apache-2.0`); those headers govern those files.
- **Signal Frontier is licensed under a code/content split:** code under the
  Apache License 2.0, creative content (rulesets and game data, writing,
  art, audio) under CC BY 4.0. The full texts and the exact boundary are in
  the distribution repository:
  https://github.com/SemperSupra/oxce-mods (files `LICENSE-CODE`,
  `LICENSE-CONTENT`, `LICENSING.md`). The Signal Frontier name and logos are
  not licensed. Studio code in this repository is Apache-2.0 where it
  carries that license; files with their own SPDX headers keep them.
