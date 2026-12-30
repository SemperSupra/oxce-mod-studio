# Next Alpha QA Handoff

Updated: 2026-12-30

## Active candidate

- PR: [#219, workshop and Visual Editors UI fixes](https://github.com/SemperSupra/oxce-mod-studio/pull/219)
- Branch: `work/qa-next-alpha-2026-12-30`
- Refresh the branch tip with `gh pr view 219 --repo SemperSupra/oxce-mod-studio --json headRefOid` before acting.
- Base: `main`; do not merge or publish while required checks are pending.
- Owner: Codex is making the current bounded fixes. No OXCE/Signal Frontier DLE assignment or Coordination ask is active.

## Corrections in this candidate

- Workshop game canvas now fits short viewports and the visible area above an on-screen keyboard. Fullscreen changes refresh the fit, and unsupported or rejected fullscreen calls produce a recoverable UI message.
- Visual Editors touch controls now use 44 px minimum targets on coarse pointers. Active editor and palette buttons expose `aria-pressed` rather than `aria-selected`; palette names include their color value.
- The Visual Editors canvas now describes its keyboard controls. Arrow keys move a visible cursor; Space/Enter applies the current pixel tool or tile; arrow keys move the selected interface element, with Shift moving 10 px. The canvas keeps focus through edits.
- The Visual Editors bundle is minified (156 KB to 75 KB), and its staged extension manifest now declares included package files so VSCE can omit its missing `.vscodeignore` warning.
- Real-browser smoke coverage now checks short and keyboard-reduced workshop viewports, mobile touch target sizes, pressed-state semantics, and keyboard pixel/tile/interface operations.

The Apple macOS HIG pass found no native AppKit, Swift, or Xcode product in this repository. Visual Editors runs inside VS Code or a browser, so its primary desktop shell guidance is VS Code UX. The touch target correction follows Apple’s current macOS guidance for touch input; it is in the editor shell, outside the OXCE engine. If a separate native Mac shell is intended, its source is not present in this checkout.

## Evidence and current state

- Runtime-host unit suite: 139/139 passed before the latest Visual Editors changes.
- Visual Editors unit suite: 4/4 passed after the keyboard work. The local browser smoke remains unrun because the isolated browser backend is unavailable.
- Visual Editors bundle build passed; minified `dist/web/app.js` is 74,717 bytes and passes `node --check`.
- Preview promotion contracts: 4/4 passed.
- JavaScript syntax and diff checks passed for the workshop changes.
- Windows-local Pages boundary probe could not create a symlink (WinError 1314). Its security assertion remains intact for Linux CI.
- GitHub Actions for PR #219 remain queued or pending with no runner evidence. Treat them as `NOT_EXECUTED_RESOURCE_GATE`, not as passed. Earlier queued PR runs from superseded commits were canceled to keep the queue focused on the branch tip.
- Local VSIX packaging could not be completed after a cancelled dependency install left `node_modules` incomplete (`binaryextensions/index.js` missing). The clean-install packaging check remains open for CI; no dependency or source workaround was added.
- Action status is volatile. Refresh it with `gh pr checks 219 --repo SemperSupra/oxce-mod-studio`; don’t carry a prior run ID forward as current evidence.
- No isolated browser or desktop MCP backend is available in this session. Host GUI use is prohibited by workspace instructions.
- Game audio’s technical browser capture requires the source-build replay. Human listening is still `NOT_RUN`.

## Product gates still open

1. PR #219: run Node tests, package checks, Chromium, Firefox, and WebKit browser replay. The Visual Editors workflow now invokes `npm run test:standalone` on each OS runner so coarse-pointer targets and pressed states are exercised, not just built.
2. Synchronized product build: qualify both VSIX packages and the local project packer on Ubuntu, Windows, and macOS runners.
3. Game: exact-source stock and ModLab engine replay, save/resume checks, captured audio integrity, then human listening and gameplay feedback.
4. Desktop: Windows Application Foundry acceptance and macOS/Windows package launch checks. This repository has no native Mac UI target; the macOS artifact is the VS Code extension and packer.
5. Accessibility: keyboard and screen-reader acceptance remains human/unverified even where automated semantics pass.

Draft PRs #209–#212 are older snapshots and must not be merged wholesale. Their diffs are stale against current `main` and would remove current runtime/profile work. Port only reviewed hunks onto a fresh base.

## Resume procedure

1. Refresh `gh pr checks 219 --repo SemperSupra/oxce-mod-studio` and the run list. If still queued, leave the state unverified and continue permitted local/static checks; do not weaken the Linux symlink test or use the host browser/desktop.
2. Run the Visual Editors instructions in `tools/visual-editors/AGENTS.md` when dependency installation is available: `npm ci`, `npm test`, `npm run package`, `npm run test:standalone`, and `npm run test:web -- --ui` from `tools/visual-editors`.
3. Fix failures on the candidate branch, rerun the affected checks, and append their run IDs and outcomes here.
4. Keep release publication and promotion separate from QA. Do not mark the synchronized alpha ready until cross-platform packaging, browser replay, game, desktop, and human acceptance gates have evidence.

## Design references

- [Apple HIG: Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos/)
- [VS Code UX Guidelines](https://code.visualstudio.com/api/ux-guidelines/overview)
