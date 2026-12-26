# OXCE system readiness audit and corrective plan

Date: 2026-12-26
Audit scope: public OXCE Mod Studio main at `56fdd28853d2545d720d7626e801cff7e5d1a10c`, plus local candidate `work/preview-readiness-1225` at `50f0a8e054cfec4206f5288fed1a60fa82c131d7`.

## Executive finding

The system has a reproducible source pipeline, pinned engine inputs, integrity-checked browser delivery, offline packaging, a portable file utility, a local build importer, and a deployment workflow separated from PR checks. Main's source build passed at `56fdd28`. Current-main evidence includes fresh-session Chromium play, but some product claims remain separate from that result. The local UI/DX candidate has 81/81 focused Node contracts and a successful content build, while browser replay of that exact candidate has not run. Do not equate any source gate, unit suite, main replay, or candidate build with complete campaign, accessibility, audio, or live-release acceptance.

## System map and seams

| Boundary | Components | Verified | Open seam |
| --- | --- | --- | --- |
| Source identity → generated game | `signal-frontier.snapshot.json`, `scripts/source-build-preview.py`, `build-content.mjs`, generator pipeline | Snapshot and content build passed; 116 source and 135 generated files | Root README archive hash is stale (`d0f28d…` versus current build `2aed533…`). README quickstart still names old cards. |
| Generated package → static runtime | `package-app.mjs`, `package-shell.mjs`, Pages staging and promotion scripts | Current-main runtime modules now in allowlist; preflight passed | release.json says `browserExecution: NOT_RUN`; CI replay evidence is a separate artifact and README points at old run. Readers can misread which evidence governs. |
| Shell → engines → game | stock/ModLab WASM, runtime host, Cedar offline path | Current-main source build succeeded and live fresh-session game reached native menu | Candidate-specific WASM replay missing. Complete campaign, tactical, audio listening, full PWA restart and human/AT acceptance remain distinct. |
| Edit/package → play local build | Portable project utility, CLI bundle, importer and separate save roots | 81/81 focused contracts and source build; local ZIP test passed before current rebase | Candidate browser end-to-end import/play/save/export/switch flow unverified. Local URL progress/cancellation is limited. |
| Native folder transfer → browser utility | Go packer (16 GiB) and browser utility (32 MiB) | Go tests passed in prior batch; each tool has its own bounds | The browser utility says to open the packer's ZIP without foregrounding that most valid packer outputs exceed browser's 32 MiB cap. |
| Main → deployment / DLE | source-build, promotion, touch qualification, DLE #79 | main `56fdd28` source build succeeded; promotion/live verification reported; #198/#199 require serial pin/canon reconciliation | touch-keyboard run `51905149318` failed and follow-up skipped. PR #200 is active and contains a pre-campaign Archive knowledge leak correction; do not duplicate or bypass it. |

## Prioritized executable corrective plan

### P0 — Preserve authority and current actor ownership

**Owner:** coordinator. **Dependency:** none.

1. Record immutable base and candidate before each batch.
   ```sh
   git fetch origin main
   git rev-parse origin/main HEAD
   git status --short
   ```
2. Do not duplicate the active Archive fix in PR #200 (`b8a9611`, base `56fdd28`). Its DLE receipt identifies native research-gated/archive content leaking into the pregame drawer and JSON. Require exact-head independent review, terminal source-build result, and DLE receipt before treating that seam as closed.
3. Keep the content lanes serial. Reconcile #198 palette pins first, then rebase/re-pin #199. The 2026-12-26 DLE says #199 has a canon hold superseding its code-only LAND. Do not combine these content/pin changes with runtime-host UI work.
4. Stop and refresh the plan if `origin/main` advances, a DLE changes disposition, or a component has a new first-claim owner.

**Accept when:** exact base/head/tree and owner state are in the batch receipt. **Stop when:** ownership, exact head, or DLE authority is ambiguous.

### P1 — Close static and deterministic gates on the candidate

**Owner:** local implementer. **Input:** candidate rebased on current main; currently `50f0a8e` atop `56fdd28`.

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

**Accept when:** all commands exit 0 on a clean exact candidate tree and shell preflight reports all static references resolved. **Stop when:** any gate fails; retain full stdout/stderr and first failing assertion. Do not relabel skipped or absent checks as pass.

### P2 — Qualify actual source build and browser journeys

**Owner:** CI/qualification actor. **Dependency:** P1.

1. Run `.github/workflows/source-build-preview.yml` on the exact candidate through ordinary PR CI. It rebuilds stock and ModLab WASM and runs `test/browser-pages-path-generated.mjs` against the generated static stage.
2. Preserve run ID, head SHA, artifact identity, screenshots and first failure. Confirm stock main menu, options/apply path, saves, offline install/readback and stale-shell recovery are independently exercised as the workflow claims.
3. On the exact stage, exercise at desktop and phone widths: stock Play; Play & inspect; Validate; bundled local build verification; local Play; identical campaign ID in release and local namespaces; export from each context; switch context; restart and verify persistence. Separately test portable project direct URL and `?project=signal-frontier` entry.
4. Use the existing isolated/browser qualification backend. Current WSL lacks the Playwright package, so use CI's pinned installed browser or the isolated browser backend. Do not substitute main's older live replay for candidate evidence.

**Accept when:** successful exact-head source build and browser artifact prove each listed path. **Stop when:** browser replay fails, stale-shell or save state is ambiguous, or source SHA differs from candidate.

### P3 — Repair public onboarding and limit seams

**Owner:** docs/DX implementer. **Dependency:** P2's stable UI labels.

1. Update `README.md` to match the live toolbar labels and progressive disclosures. Replace stale card references and outdated staged archive digest with values from the accepted current build receipt. Replace old workflow run link only with the exact accepted run.
2. Update screenshot only from the accepted candidate/live build. Preserve provenance and scope statements.
3. Update packer/browser utility guidance to state clearly that the Go packer supports up to 16 GiB while browser import is capped at 32 MiB. Give a clear split: use browser utility only for packages under its cap; use Go verify/unpack for larger archives. Add an executable boundary test or validation message so a user gets the answer before a long transfer.
4. Ensure the local build CLI output identifies ZIP hash, bytes, project/revision and gate, and document that packaging says `runtime: NOT_RUN`.

**Accept when:** README labels match UI, all digest claims resolve to a named accepted receipt, screenshot depicts that UI, and both size paths have an exercised example. **Stop when:** an evidence digest or current label is not backed by a recorded build.

### P4 — Reconcile operations, evidence and release claims

**Owner:** coordinator + exact-head reviewer. **Dependency:** P2/P3.

1. Read latest DLE #79, current PR #200 and serial #198/#199 dispositions. Receipt actual evidence, not just provider completion.
2. Reconcile main source build, deploy/live readback, touch-keyboard failure, and skipped follow-up with distinct statuses. Diagnose run `51905149318` from its artifact and per-target receipts before rerun; its job matrix includes desktop, Firefox, Android emulation, WebKit mobile/tablet and iOS Safari.
3. Keep package record `browserExecution: NOT_RUN` explicitly described as package-time metadata if unchanged. Link the exact workflow artifact as later execution evidence. Never imply a browser run rewrites the release manifest.
4. Request independent review of exact candidate SHA after CI is terminal. Record verdict and unresolved limitations in DLE. Merge/deploy only through the owning approval and current promotion process.

**Accept when:** no evidence layer is conflated, all exact IDs/hashes resolve, and DLE records accepted state, blockers and next action. **Stop when:** required exact-head review is absent, any run is nonterminal, or release/live bytes do not match.

## Current execution ledger

- Candidate: `work/preview-readiness-1225` at `50f0a8e`, five commits ahead of `origin/main` `56fdd28`; working tree clean at audit start.
- Static runtime and save suite: **81/81 PASS** on candidate. Package preflight: **3/3 PASS** after updating current-main module allowlist.
- Content build: **PASS**, 116 source files, 135 content files, source gate `PASS_RUNTIME_UNVERIFIED`, archive SHA-256 `2aed5336302046e9fd09ee32f52fe9abd9847c3193c466943dbf6143a913d6af`, runtime **NOT_RUN**.
- Independent read-only review: no findings in local bundle loading, save isolation/export selection, progressive disclosure or allowlist.
- Candidate browser replay, local-build actual WASM play/save/export loop, live deployment and human/AT acceptance: **NOT_RUN**.
- Main PRs #198/#199: dirty against current main with serial pin/canon work per DLE. PR #200: open, clean, runtime-host-only pregame Archive correction on exact main.

## Minimal handoff

Start with P0 ownership refresh, then P1 exact-tree commands. For each batch, report `EXECUTED_PASSED`, `EXECUTED_FAILED`, or `NOT_EXECUTED_*`, the exact SHA, command, run ID and artifacts. A less experienced actor should stop at the first failed gate and hand off the raw evidence rather than trying a second path or editing protected pins.
