# OXCE Ruleset Web

Provides OXCE `.rul` schema completion and diagnostics through Red Hat YAML in VS Code, including web extension hosts. YAML provides syntax highlighting.

Schemas come from [OpenXcom/vscode-ruleset](https://github.com/OpenXcom/vscode-ruleset/tree/089e560e60819ec0b35d834f0b6dc65b5ea76d06), version 0.9.45, under the MIT license. Relative references preserve both OXC and OXCE schema graphs. This extension does not execute the game engine.

## Use

In Codespaces, the post-attach script installs Studio, Red Hat YAML and the bundled Ruleset Web VSIX. In github.dev, install or enable Red Hat YAML from the extension recommendations if it is available in your browser. The workspace settings provide the schema directly. github.dev does not automatically install arbitrary VSIX files.

## Rebuild

Run `node tools/oxce-ruleset-web/check.mjs` to check references and the distributed VSIX digest. To regenerate schemas, check out the pinned upstream commit, run `npm ci` and `node build/index.js` in that checkout, then run `node tools/oxce-ruleset-web/localize.mjs /path/to/checkout/schemas .vscode/oxce-schemas`. Review the changes before packaging with `bash tools/oxce-ruleset-web/build.sh /absolute/path/output.vsix`. Update the installer and check script digests when replacing the bundled VSIX.

The browser qualification used VS Code Web 1.151.1, Chromium 158 and Red Hat YAML 1.24.0. Both the workspace schema and the packaged extension were tested for completion, valid input and rejection of an unknown property.

## Browser qualification

The test module in `test/browser.mjs` opens `invalid.rul`, `valid.rul` and `completion.rul` in a VS Code Web test workspace. Bundle it with esbuild for browser CommonJS with `vscode` external. Use it as the extension test entry with Red Hat YAML installed. Test once with the workspace settings and once with the unpacked Ruleset Web VSIX activated and the workspace schema mapping removed. The test checks YAML language association, unknown-property diagnostics, valid-file diagnostics and OXCE property completion.
