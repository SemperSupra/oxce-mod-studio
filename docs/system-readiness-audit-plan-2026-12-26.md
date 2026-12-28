# OXCE system readiness audit and corrective plan

Date: 2026-12-26
Audit scope: public OXCE Mod Studio main at `317db4238e06ec8923953f92dc61455d99a33843`, plus PR #201 candidate `work/preview-readiness-1225` at `54f51a5d37c1263a4654f9da4da3c43a1ba385f1` (12 commits ahead, 0 behind at this audit snapshot; one docs-only plan refresh follows).

## Executive finding

The system has a reproducible source pipeline, pinned engine inputs, integrity-checked browser delivery, offline packaging, a portable file utility, a local build importer, and deployment separated from PR checks. Main `317db423` is live and passed promotion/live-byte verification in run `51970619095`. Its live release manifest remains `browserExecution: NOT_RUN`, `pwaOffline: NOT_RUN`, `completeGame: NOT_QUALIFIED`, with no native downloads; these are the status fields for deployed bytes, not a claim that later candidate runs rewrote the manifest. PR #201 has 115/115 local runtime contracts and 3/3 shell-preflight checks from this audit session; its portable browser matrix passed, while its exact-head compiled source-build/browser replay is still pending. Its markup starts with Library & tools collapsed and adds a browser assertion for the explicit disclosure interaction; that assertion remains unaccepted until the exact source-build replay is terminal. PR #203 has a separate exact-head source-build and native opening victory/sample recovery evidence, but remains a first-playable candidate, not full-campaign acceptance. Do not equate any source gate, unit suite, main replay, or candidate build with complete campaign, accessibility, audio, or live-release acceptance.

## System map and seams

| Boundary | Components | Verified | Open seam |
| --- | --- | --- | --- |
| Source identity → generated game | `signal-frontier.snapshot.json`, `scripts/source-build-preview.py`, `build-content.mjs`, generator pipeline | Snapshot and content build passed; 116 source and 135 generated files | Root README archive hash is stale (`d0f28d…` versus current build `2aed533…`). README quickstart still names old cards. |
| Generated package → static runtime | `package-app.mjs`, `package-shell.mjs`, Pages staging and promotion scripts | Current-main runtime modules now in allowlist; preflight passed | release.json says `browserExecution: NOT_RUN`; CI replay evidence is a separate artifact and README points at old run. Readers can misread which evidence governs. |
| Shell → engines → game | stock/ModLab WASM, runtime host, Cedar offline path | Main promotion and live-byte readback passed; PR #203 exact source-build and opening/sample native evidence passed | The live manifest still says browser/PWA NOT_RUN. Complete campaign, exact-candidate local-build workflow, macOS WebKit desktop startup, iOS Safari, audio listening and human/AT acceptance remain distinct. |
| Edit/package → play local build | Portable project utility, CLI bundle, importer and separate save roots | Local bundle paths are covered by the 115/115 runtime contract run; PR #201's exact candidate replay remains pending | Candidate browser end-to-end import/play/save/export/switch flow unverified. Local URL progress/cancellation is limited. |
| Native folder transfer → browser utility | Go packer (16 GiB) and browser utility (32 MiB) | Go tests passed in prior batch; each tool has its own bounds | The browser utility says to open the packer's ZIP without foregrounding that most valid packer outputs exceed browser's 32 MiB cap. |
| Main → deployment / DLE | source-build, promotion, touch qualification, DLE #79 | main `317db423` promotion/live verification passed; PR #203 corrected source metadata and exact source-build passed; #198/#199 remain separate serial pin/canon lanes | PR #202 repairs diagnostic classification but iOS Safari still has no product observation because WebDriverAgent never listened (run `51980802111`). PR #203 strategic follow-up and complete campaign remain open. |

## Prioritized executable corrective plan

### P0 — Preserve authority and current actor ownership

**Owner:** coordinator. **Dependency:** none.

1. Record immutable base and candidate before each batch.
   ```sh
   git fetch origin main
   git rev-parse origin/main HEAD
   git status --short
   ```
2. PR #200 is merged in main `317db423`; its Archive/canon correction is closed for that exact content. Preserve its receipt and do not reopen or duplicate it without new evidence.
3. Keep the content lanes serial. Reconcile #198 palette pins first, then rebase/re-pin #199. The 2026-12-26 DLE says #199 has a canon hold superseding its code-only LAND. Do not combine these content/pin changes with runtime-host UI work.
4. Stop and refresh the plan if `origin/main` advances, a DLE changes disposition, or a component has a new first-claim owner.

**Accept when:** exact base/head/tree and owner state are in the batch receipt. **Stop when:** ownership, exact head, or DLE authority is ambiguous.

### P1 — Close static and deterministic gates on the candidate

**Owner:** local implementer. **Input:** PR #201 based on `317db423`, exact head `54f51a5` at this audit snapshot.

Run from repository root with Node 24 (CI uses 24.22.1), Go 1.23.12, Python 3:

```sh
git diff --check origin/main
node --check rdte/runtime-host/app.mjs
node --check scripts/bundle-local-build.mjs
node --test rdte/runtime-host/test/runtime-host.test.mjs rdte/runtime-host/test/preview_reliability.test.mjs rdte/runtime-host/host-feedback.test.mjs rdte/runtime-host/test/touch-text-input.test.mjs rdte/runtime-host/test/local-build.test.mjs rdte/runtime-host/test/cairn-globe.test.mjs rdte/runtime-host/test/cairn-intro.test.mjs rdte/runtime-host/test/stale-shell.test.mjs
node --experimental-vm-modules --test rdte/runtime-host/test/check-package-shell.mjs
python3 rdte/pages-preview/probe.py
python3 scripts/test-preview-promotion.py
python3 scripts/source-build-preview.py adapter rdte/studio-git-transport/src
```

Also run the portable/workspace/local-packer workflows from their exact workflow commands, not a hand-selected subset.

**Accept when:** all commands exit 0 on a clean exact candidate tree and shell preflight reports all static references resolved. This session ran the listed runtime suite (115/115) and shell preflight (3/3) with exit 0. **Stop when:** any gate fails; retain full stdout/stderr and first failing assertion. Do not relabel skipped or absent checks as pass.

### P2 — Qualify actual source build and browser journeys

**Owner:** CI/qualification actor. **Dependency:** P1.

1. Run `.github/workflows/source-build-preview.yml` on the exact candidate through ordinary PR CI. It rebuilds stock and ModLab WASM and runs `test/browser-pages-path-generated.mjs` against the generated static stage.
2. Preserve run ID, head SHA, artifact identity, screenshots and first failure. Confirm stock main menu, options/apply path, saves, offline install/readback and stale-shell recovery are independently exercised as the workflow claims.
3. On the exact stage, exercise at desktop and phone widths: stock Play; Play & inspect; Validate; bundled local build verification; Play local build; identical campaign ID in release and local namespaces; export from each context; switch context; restart and verify persistence. The current source-build browser harness covers release play/save/offline/recovery, but the local build bundle import/play/save/export/context-switch path is still not an accepted result until that exact path is exercised.
4. Use the existing isolated/browser qualification backend. Current WSL lacks the Playwright package, so use CI's pinned installed browser or the isolated browser backend. Do not substitute main's older live replay for candidate evidence.

**Accept when:** successful exact-head source build and browser artifact prove each listed path. **Stop when:** browser replay fails, stale-shell or save state is ambiguous, or source SHA differs from candidate.

### P3 — Repair public onboarding and limit seams

**Owner:** docs/DX implementer. **Dependency:** P2's stable UI labels.

1. Update `README.md` to match the live toolbar labels and progressive disclosures. Replace stale card references and outdated staged archive digest with values from the accepted current build receipt. Replace old workflow run link only with the exact accepted run. The local build guide now names `Library & tools → Your projects → Play a local build` and the **Play local build** action; that navigation is in PR #201, not yet live.
2. Update screenshot only from the accepted candidate/live build. Preserve provenance and scope statements.
3. Update packer/browser utility guidance to state clearly that the Go packer supports up to 16 GiB while browser import is capped at 32 MiB. Give a clear split: use browser utility only for packages under its cap; use Go verify/unpack for larger archives. Add an executable boundary test or validation message so a user gets the answer before a long transfer.
4. Ensure the local build CLI output identifies ZIP hash, bytes, project/revision and gate, and document that packaging says `runtime: NOT_RUN`.

**Accept when:** README labels match UI, all digest claims resolve to a named accepted receipt, screenshot depicts that UI, and both size paths have an exercised example. **Stop when:** an evidence digest or current label is not backed by a recorded build.

### P4 — Reconcile operations, evidence and release claims

**Owner:** coordinator + exact-head reviewer. **Dependency:** P2/P3.

1. Read latest DLE #79 and #198/#199/#201/#202/#203 dispositions. Receipt actual evidence, not just provider completion.
2. Reconcile main source build/deploy/live readback and touch failures with distinct statuses. The six passing touch targets are Chromium desktop/mobile/tablet, Firefox desktop, and WebKit mobile/tablet. macOS WebKit desktop failed at engine startup; iOS run `51980802111` stopped in WebDriverAgent before Safari, so iOS product behavior is NOT_EXECUTED.
3. Keep package record `browserExecution: NOT_RUN` explicitly described as package-time metadata if unchanged. Link the exact workflow artifact as later execution evidence. Never imply a browser run rewrites the release manifest.
4. Request independent review of exact candidate SHA after CI is terminal. Record verdict and unresolved limitations in DLE. Merge/deploy only through the owning approval and current promotion process.

**Accept when:** no evidence layer is conflated, all exact IDs/hashes resolve, and DLE records accepted state, blockers and next action. **Stop when:** required exact-head review is absent, any run is nonterminal, or release/live bytes do not match.

## Current execution ledger

- Audit-session candidate: PR #201 at `54f51a5`, 12 commits ahead and zero behind current main `317db423` before this docs-only plan refresh. Exact-head static review found no blocker. The exact-head source-build/browser replay is pending; portable Chromium/Firefox/WebKit jobs were in progress at the last readback. The newly added disclosure assertion has not run on this head yet; see PR #201 for current checks.
- Static runtime/save suite: **115/115 PASS**. Shell/package preflight: **3/3 PASS**. The browser test now asserts Library & tools begins collapsed and opens through its keyboard-operable summary; the exact candidate source-build must execute that assertion before it is accepted.
- Main source build and live deployment: promotion run `51970619095` passed. Live HTTP/readback and current release-manifest states are in DLE #79 comment `8098249778` and the latest checkpoint in this issue.
- PR #203 exact-head source-build `51982215857`: **PASS**, deploy and verify-live **SKIPPED**. Native opening victory/sample recovery/cold reload run `51984451756`: **PASS**. Strategic follow-up and complete campaign: **OPEN**.
- PR #201 candidate-specific full source-build/browser run, local-build bundle play/save/export/context switch, public deployment of these PRs, accessibility/human acceptance: **NOT ACCEPTED** (PR #201 exact-head source-build pending; other paths unverified).
- PR #202 contract: **PASS** at `afb10a9`; iOS Safari: **NOT_EXECUTED** due WebDriverAgent startup failure. PRs #198/#199 remain separate serial pin/canon lanes. PR #200 is merged in main; do not duplicate it.

## Minimal handoff

Start with P0 ownership refresh, then P1 exact-tree commands. For each batch, report `EXECUTED_PASSED`, `EXECUTED_FAILED`, or `NOT_EXECUTED_*`, the exact SHA, command, run ID and artifacts. A less experienced actor should stop at the first failed gate and hand off the raw evidence rather than trying a second path or editing protected pins.
