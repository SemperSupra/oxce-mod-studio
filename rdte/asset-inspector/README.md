# OXCE ModStudio — asset inspector R0

Read-only engineering candidate. Select an extracted standalone game or mod resource folder. The browser and JSON CLI use one host-neutral inspection core. No uploads, source modifications, server-side parsing, engine launches, or effective VFS resolution. Use a trusted/quiescent checkout; the CLI is not a concurrent filesystem security sandbox. The folder picker can only inspect bytes supplied by the browser. The initial prototype uses English interface labels.

## Run the browser

Extract this package, then from its folder run `python3 -m http.server 8765 --bind 127.0.0.1`. Open `http://127.0.0.1:8765/index.html` in a recent Chromium browser. Select the extracted mod or game folder. Filter by format or path; select an asset. For sprite frames, enter the actual asset dimensions (32×40 is an initial example, not universal), frame index and an explicit palette bank. For LOFT, choose the raw template index. Close the local server with Ctrl+C. The local server only serves the workbench, not the mod data.

## JSON automation and agent interface (Node 22+)

```
node cli.mjs capabilities
node cli.mjs inventory /path/to/extracted-mod
node cli.mjs inspect /path/to/extracted-mod data/SF_ORIGINAL/UNITS/SFSURVEY.PCK 32 40 32
node cli.mjs inspect /path/to/extracted-mod data/SF_ORIGINAL/GEODATA/PALETTES.DAT 32 40 0 1
node --test test.mjs
```

All responses carry schema version and source-only evidence grade, or a controlled JSON error with exit 2. A source SHA256 identifies each inspected asset; PCK includes the TAB identity. 32-bit TAB frames only; files without a TAB are inventory-only. No implied native frame dimensions or effective palette. PNG header inspection is not full PNG validation; browser decode is separate. CAT supports the named RIFF PCM layout, not all historical CAT variants. MAP shows selected local-z raw tile indices in an accessible coordinate table (up to 1024 visual cells); MCD and RMP expose selected packed records and raw bytes. The frame field selects a template/record/level for those formats. The conventional same-root MAPS/ROUTES pairing is explicitly source-only; missing MAP leaves coordinates and bounds unresolved. LOFT preview uses raw bits, SCR preview assumes the raw 320×200 profile. Asset inventory is selected-folder scope, not engine-resolved dependency graph. No editing or conversion.

## RDTE

`node --test test.mjs` verifies positive and adverse source cases. `python3 browser-test.py EXTRACTED_PUBLIC_SF_PACKAGE EVIDENCE_DIR` requires Playwright and a Chromium executable on PATH. It exercises the real UI, verifies canvas pixels against CLI data and checks the source bytes are unchanged. The test corpus is the public original-only 95-file Signal Frontier package from run 46785086421, artifact 15558499004, inner SHA256 27bca952e7f493d8672c98dcb6a2eccbbd3ed4c3dbf80d38786e78ebbfec75d9. No private fixtures are needed or included. R1 additionally tests NFC-equivalent path collisions, inherited object keys, PCM chunk padding/length and byte-rate consistency. The workflow retains expected RED results against the immutable R0 public core. The four current Frontier Archive SCRs are compared pixel-for-pixel with CLI indices and explicit palette bank; this is source rendering, not engine fidelity. Browser/CLI equivalence is not manual accessibility or native visual acceptance.

Next: integrate the selected-root adapter into VS Code Web and connect resource-reference and effective resolution evidence from existing Studio semantic provider and ModLab. Do not fork the ruleset editor, asset encoder, or canonical graph.

R2 stock source reference: MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d, `src/Mod/MapDataSet.cpp` and `src/Battlescape/BattlescapeGenerator.cpp`. MAP file rows are y/x, first file level highest local z; MCD is 62 bytes; RMP is 24 bytes, local node IDs 0–250 and directional/unused values 251–255. No claims about MCDPatch, effective datasets, route stitching, tactical playability or native collision. R2 adds five independent synthetic discriminators plus actual fixture byte comparison for the three formats. R1 evidence is retained in prior runs; the new workflow tests R2 against the exact R1 public baseline and all current source regressions.

## Visual QA (R2.2)

The actual browser capture matrix exercises 1360, 768, 375 and 320 CSS-pixel widths on the same real MAP asset. The checks require no page overflow, context-correct controls, persistent tile legend, keyboard-operable named scroll region, and pinned row/corner coordinates when scrolled on small screens. The run emits unretouched start/end screenshots with SHA-256 identities and a separate `visual-qa-receipt.json`. Geometry assertions are deterministic QA, not an aesthetic or manual assistive-technology verdict. Review captures against the task and record critique and corrections separately; keep original asset bytes and prior screenshots unchanged.

R2.3 uses filename-first inventory cards with exact path in the accessible name, a compact mobile filter row, and a one-based human level label with explicit raw z. It checks Chromium's real accessibility tree for the named MAP region, table and coordinate headers, captures the focused task viewport at narrow widths, and checks that replacing the folder clears stale source identity. These are bounded automated accessibility checks, not manual screen-reader qualification.

## R3 — digital audio review (draft)
The shared browser/Node PCM parser scans 8-bit unsigned and 16-bit signed RIFF/WAVE data. WAV and the supported named-WAV CAT layout expose exact sample count, peak/RMS in dBFS (null for digital silence), DC, rail/zero counts, zero-frame runs, boundary levels and up to 32 channels of independent statistics. Review cues are heuristic, not clipping, audible clicks, perceptual loudness or musical-quality verdicts. A CAT sample index selects validated embedded WAV bytes for explicit playback. Switching or invalidating an asset stops and clears old media. No autoplay, source writes or network upload. Browser test compares independent Python wave decoding to shared measurements, checks actual Chromium decoder metadata and captures desktop/320px review controls. Browser decode does not prove audible output, stock game playback, mixing, assistive-technology operation or independent listening critique. Those gates remain separate.

### R3.1 visual critique correction
Actual R3 desktop and 320px captures exposed native controls rounding a subsecond clip to 0:00 / 0:00, no CAT index range, excessive decimal precision and a large JSON wall. Display exact millisecond duration, selected sample/count/raw index, one-decimal dBFS, readable cue labels and a keyboard-actionable Play/replay with live completion state; retain the complete raw JSON behind a native disclosure. Browser tests explicitly exercise playback/ended and replay, not hardware output or independent listening.
