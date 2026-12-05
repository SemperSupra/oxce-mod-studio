# Actual Code OSS embedded-engine acceptance

This isolated qualification composes existing measured public artifacts and runs the installed OXCE Mod Studio extension inside the source-built MIT Code OSS web workbench. Its Play, Debug, and Validate commands open the real nested webview and stock OXCE / ModLab workshop. The separate Code OSS authoring qualification remains necessary for edits, save, reload, and YAML diagnostics.

## Immutable inputs

`embedded-inputs.json` pins the run, source commit, artifact ID, artifact name, provider digest, and downloaded ZIP digest for each input. Assembly checks completed run status, exact source identity, ZIP CRC, extraction bounds, and extension content. The qualification workflow checks out the two source trees at their exact commits.

| Input | Exact source / artifact | Reuse boundary |
| --- | --- | --- |
| Code OSS host | Public host source `837451ccc77658c526c2565010fec5082174130f`; run `47540069115`, artifact `15940349644` | The Code OSS build and assembly steps succeeded. The independent authoring journey failed. Only its built distribution is reused. |
| Installed Studio VSIX | Public product `2d70a8eda715b43bfbe6f57568cdd2eef75c2d89`; successful run `47540537434`, artifact `15941745011` | Exact package SHA256 `69b7cb6f9e2d9a0f2b8e59121deafb15bb8126292704b4c5a7324f84951b6eb6`, also qualified by the native Windows job. |
| Complete workshop site | Public runtime `7c1aa47b52c147e2bedfef5568224d60f61e1e64`; successful run `47540398073`, assembled-site artifact `15940289747` | Both measured engines, source snapshot, generated content, and corresponding-source downloads are retained. The similarly named qualification artifact contains reports and is not the site. |
| Runtime test helpers | Public runtime `06e032a6f43784380f30bbaf277a9245ddfed69a` | This revision changes two engine pins in the standalone workflow; its runtime product files are unchanged from the site's source. |
| Shared host adapter | Public adapter `0c83a0d199aeb46c89c832f983ee1c57a054e15a`, included in the workshop artifact | The Code OSS host uses the exact verified workshop `index.mjs` and `indexeddb.mjs`. The unchanged VSIX bundles the prior adapter API; this actual journey qualifies interoperability against the same source store. |

The host adapter adds clean published-snapshot adoption to the older Studio adapter. It preserves the same repository and IndexedDB interfaces. This composition does not rebuild or relabel the VSIX. The assembly receipt records both its exact package digest and the external shared adapter digests.

Before replacement, assembly pins the old `index.mjs` blob `586484b0124f29b5ea62b0d4e5a12e69f5dc321f` / SHA256 `531b73d4b038d1a655caee454171ebffc84b61d5dd9cc0c36d0bfabe5325fb88` and new blob `6ad61a5db9341e68558b8727c0ced4a7ac117d29` / SHA256 `6985490caf9c01f0e7a59464ad0d3d8773e9f4f29821c08005de79d7f0ea45ee`. Independent source comparison shows that the difference is exactly the additive 38-line adoption export. The `indexeddb.mjs` bytes are identical, and the original Studio `bridge.mjs` stays unchanged; their SHA256 and Git blob identities are also asserted and recorded. Host/workshop module equality is required after composition.

## Executed journey

1. Open the actual workshop, which imports and verifies all 49 files from published Signal Frontier source `d9f00356aa0e1e18935ca246ac3aa05babf3206b`. Independently read the resulting repository identity, full file digests, and source tree from IndexedDB.
2. Open that same project in Code OSS. Set the application-scoped workshop URL through the actual user Settings editor. Invoke the installed extension's commands, require its direct-parent MessageChannel acknowledgement, and inspect its isolated nested webview.
3. Use Play to create a stock OXCE campaign. Save, capture nonzero native mixer PCM, and exit through the native game UI.
4. Close the actual panel and use Debug to restore the same save with ModLab. Compare the full base and funds data, capture PCM, require a complete native compiler trace, and exit normally.
5. Use Validate to require a complete native validation trace and exit zero. The persisted campaign save must remain byte-identical.
6. Use Play again to restore the campaign in stock OXCE. Compare its base and funds data and exit normally. Verify that the authoritative source tree and generation did not change.

Every exported runtime receipt must match the complete measured engine identity from the pinned engine entry, including factory, WASM, producer manifest, and source identity. The assertion also binds the project, repository, source commit, generation, tree, content archive, requested mode, and campaign save ID.

## Test-only HTTPS scope

The test serves Code OSS and the workshop on `https://localhost:3298`, sharing their authoritative project store. Code OSS webviews keep their separate UUID origin at `https://<uuid>.localhost:3299`. The production webview-origin validator is unchanged. The configured workshop URL remains HTTPS and is set at the user scope required by the installed extension.

The workflow creates a disposable certificate with only localhost test names. Chromium trusts only that certificate's SPKI for the duration of this process. No blanket certificate bypass, production endpoint change, CSP change, or origin-validation exception is introduced. External network requests are blocked by the test context. The private key resides in the runner's temporary directory, is deleted on exit, and is excluded from evidence uploads.

## Running and reviewing

Publish these five files on an isolated public qualification branch: this README, `embedded-inputs.json`, `embedded-assemble.py`, `embedded-smoke.cjs`, and `.github/workflows/studio-embedded-host-rdte.yml`. The workflow uses read-only repository and Actions permissions. It composes artifacts, installs locked test dependencies, and runs the actual browser journey. It does not publish a site or change a private branch.

Review `embedded-assembly-receipt.json`, `embedded-host-receipt.json`, the exported native saves, diagnostics and traces, PCM files, screenshots of the Code OSS panels, and browser logs. A failed stage retains its first-failure screenshot and visible runtime error. A build artifact's presence does not qualify its independent authoring journey.

The local candidate can be checked for syntax and artifact assembly without a browser. Actual embedded acceptance is **NOT_RUN** until this workflow completes successfully. The Signal Frontier mission-source gate remains **BLOCKED**; the explicit diagnostic consent is required on every panel. This test does not qualify authored-edit rebuilds, private Git synchronization, human listening or acceptance, or the complete game.
