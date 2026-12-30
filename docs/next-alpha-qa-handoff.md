# Next Alpha QA Handoff

Updated: 2026-12-30

## Active candidate

- PR: [#219, workshop and Visual Editors UI fixes](https://github.com/SemperSupra/oxce-mod-studio/pull/219)
- Branch: `work/qa-next-alpha-2026-12-30`
- Refresh the branch tip with `gh pr view 219 --repo SemperSupra/oxce-mod-studio --json headRefOid` before acting.
- Base: `main`; do not merge or publish while required checks are pending.
- Codex owns this candidate. The Coordination ask view returned no open asks for Codex on December 30. The DLE graphics experiment is active and its results are recorded below.

## Corrections in this candidate

- Workshop game canvas now fits short viewports and the visible area above an on-screen keyboard. Fullscreen changes refresh the fit, and unsupported or rejected fullscreen calls produce a recoverable UI message.
- Visual Editors touch controls now use 44 px minimum targets on coarse pointers. Active editor and palette buttons expose `aria-pressed` rather than `aria-selected`; palette names include their color value.
- The Visual Editors canvas now describes its keyboard controls. Arrow keys move a visible cursor; Space/Enter applies the current pixel tool or tile; arrow keys move the selected interface element, with Shift moving 10 px. The canvas keeps focus through edits.
- The Visual Editors bundle is minified (75,334 bytes), and its staged extension manifest now declares included package files so VSCE can omit its missing `.vscodeignore` warning.
- Real-browser smoke coverage now checks short and keyboard-reduced workshop viewports, mobile touch target sizes, pressed-state semantics, and keyboard pixel/tile/interface operations.

The Apple macOS HIG pass found no native AppKit, Swift, or Xcode product in this repository. Visual Editors runs inside VS Code or a browser, so its primary desktop shell guidance is VS Code UX. The touch target correction follows Apple’s current macOS guidance for touch input; it is in the editor shell, outside the OXCE engine. If a separate native Mac shell is intended, its source is not present in this checkout.

## What changed after the first qualification run

The first run on commit `164bdb6` passed the portable browser checks and the Windows and macOS editor checks. Linux found that Codespaces would install an older Visual Editors bundle. The game workflow also caught a change to its pinned replay input before gameplay began. Both failures are visible in [VSIX qualification](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52804858380) and [the source build](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52804858476).

Visual Editors 0.1.1 now has its own checked-in VSIX, installer digest, and release asset name. The editor keeps focus through redraws, shows the active keyboard cell, and displays peaks from both audio channels. Trimming to the displayed end of a clip preserves the last sample. Switching tabs stops active and pending playback. Tests cover a right-channel impulse and compare the exported trim sample for sample.

The compiled game replay still starts from the original pinned input blob. The staged harness imports a separate short-viewport check. The Workshop now immediately invalidates obsolete save slots when the strategic posture changes. The macOS cold-resume failure on the previous main build needs a successful replay on the corrected candidate. [Earlier macOS run](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52791769748)

## Reproduce the qualification

1. Check out the tip of PR 219. In `tools/visual-editors`, run `npm ci`, `npm test`, `npm run package` and `npm run verify:workspace`. The workspace check rebuilds the bundle and verifies every packaged payload file, the installer digest, reinstall behavior and corrupt-package rejection. Run `npm run package` again before `npm run test:web -- --ui` because workspace verification rebuilds the dist directory. Run `npm run test:standalone` for keyboard, audio and offline checks.
2. Run `python3 rdte/pages-preview/test-transform.py` before compiling either engine. This checks preservation of the historical replay and rejects altered inputs. For full gameplay results, inspect the Linux and macOS replay artifacts in the source-build workflow.
3. Refresh current checks with `gh pr checks 219 --repo SemperSupra/oxce-mod-studio`. Match the commit before attributing results. Local evidence for this correction includes 127 runtime tests, four editor tests, all three installer tests, four promotion tests, and the replay transformation checks. The installer and the fresh build matched VSIX SHA-256 `6ff67f5210aa9e086d945202452c6c16fbe256e33bb1e1d0f8271f787db62b31`.

## Cross-platform results and actor readback

At `fde70f6`, both VSIX products passed on Ubuntu, Windows and macOS, including standalone Visual Editors, VS Code Web edit/save and the Linux installer comparison. Chromium, Firefox and WebKit portable-workspace checks also passed. [VSIX matrix](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52830172185) · [Portable matrix](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52830172009)

The graphics workstream observed a 66 CSS pixel canvas shift when the last runtime message expired. In a separate 844 × 390 isolated Chromium shell check, one shorter message moved the canvas 54.875 px at constant scroll. Moving messages below the session controls gave identical canvas position and size before, during and after the message. The compiled replay checks this condition alongside the keyboard viewport. The graphics workstream's DPR/raster, held-input, real-device and cold-review experiments remain independent. [Published RDTE run](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52821492052)

The staged front page now leads with Play and discloses first-launch instructions, project editing, desktop downloads, feedback and licensing on demand. The 320 px isolated Chromium check found no horizontal overflow, loaded the existing Cairn art, opened the authoring links and reported zero console warnings or errors. At the live public root the previous page had only a game link.

## Latest tester-facing corrections

Visual Editors 0.1.2 keeps file actions and the canvas visible on first use. Open **Export** for output formats and **Frames and layers** for timeline controls. Animation opens those controls immediately. Verify that duplicating a frame keeps its controls open and that Enter opens Export from the keyboard. The packaged editor includes a favicon and uses the existing project artwork. Its SHA-256 is `ae30596f178336a9518c2e0cc4bd9509beb0b60c27a2a71c2d1b78ec1d2188af`.

The preceding candidate passed the Windows desktop CLI install, update and removal path and all three packer builds. Downloaded packages from the three VSIX runners were byte-identical to their installer copies. Recheck these same paths for the new version. [Windows and VSIX qualification](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52833042935) · [Packer qualification](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52833047738)

A fresh isolated Chromium profile reached the stock main menu from the published alpha. The first launch took about 103 seconds on this connection. The staged canvas hides the redundant transparent SDL browser pointer while preserving the game-drawn pointer. The isolated cursor check reproduced the original image, reported zero image-policy violations and retained the normal pointer on host controls. The published engine reported a deprecated SDL audio API and GPU readback diagnostics. VSCE also reports an upstream Secretlint dependency deprecation during installation.

## December 30 workload and game text correction

The candidate at `f7982a0` passed Visual Editors and Ruleset VSIX qualification on all three
operating systems. Each runner produced the same sealed VSIX bytes. Windows Sandbox also
installed, upgraded and removed the editors, and its candidate packer restored all 137 Signal
Frontier project files with matching paths and hashes. The Linux packer restored the same project.
The isolated guest produced a health screenshot locally, but the reviewer connection timed out.
[VSIX results](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52836260799) ·
[Packer results](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52836362736)

A fresh subsurface campaign reached the February reward and increased the base from six to
seven scientists. Its event title exposed an internal string key. The five profile language
files now provide player-facing event names. Reproduce the research route and acceptance
checks in the [strategic profiles playthrough](signal-frontier-strategic-profiles-prototype.md#subsurface-research-playthrough).
The pre-event autosave SHA-256 was `efe375d5285b587624eb50da5178da690c564d856be1552f9be8c1098c90d9cf`.
The post-reward quicksave SHA-256 was `f9648eb40ce259652dba0e7a4aac208debff05bdf0683211eb39bce4f86d9da7`.
[Game build used for the playthrough](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/52836260769)

## Remaining acceptance

- Automated qualification covers standalone browsers, the VS Code webview and cross-platform packages. Use the source-build artifacts for exact-engine saves, continuation, and technical audio capture.
- Native Windows desktop distribution uses Windows Application Foundry. A Windows Sandbox reviewer must launch the actual product and exercise the published entry point. The macOS products in this checkout are the extensions and project packer.
- Record a tester's screen-reader, listening and gameplay observations against the actual candidate. A browser screenshot or a valid WAV file alone cannot establish those outcomes.
- The current public release is `v0.1.0-alpha.1`. Build the next synchronized alpha from one accepted revision. Release inputs now use the same checked-in VSIX bytes installed by Codespaces. The publisher compares those bytes against the exact product revision before handing the assets to Windows Application Foundry. Older draft PRs 209–212 contain obsolete snapshots. Compare individual requested changes before porting them.

## Design references

- [Apple HIG: Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos/)
- [VS Code UX Guidelines](https://code.visualstudio.com/api/ux-guidelines/overview)
