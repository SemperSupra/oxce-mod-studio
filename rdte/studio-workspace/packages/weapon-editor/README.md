# OXCE Mod Studio — weapon inspector experiment

Status: experimental v0.1 vertical slice.

This package is a VS Code web extension intended to run in VS Code for the Web / github.dev. It operates on ordinary OXCE `.rul` source files. The source remains authoritative.

Current bounded capability:

- recognize explicit local firearm entries with `battleType: 1` **and** bounded partial weapon overrides that inherit `battleType` from the selected master/dependency but contain weapon-signature fields such as `accuracySnap`, `accuracyAimed`, `tuSnap`, `tuAimed`, or `fireSound`;
- display the canonical `STR_*` identity and rule kind;
- label the current view as `SOURCE/TEXT` evidence rather than engine-authoritative evidence;
- edit only already-present supported scalar fields;
- patch the original scalar source span directly;
- preserve comments, unknown fields, ordering and unrelated source text;
- refuse invalid YAML, unsupported fields, missing fields and type-changing edits.

The partial-override recognition rule is intentionally bounded. It does not attempt to reconstruct the master or claim the final effective item kind from source alone. The trusted OXCE oracle remains authoritative for effective master+mod semantics.

The extension deliberately does not claim that a source-valid weapon is engine-valid. OXCE authoritative evidence is a separate layer.

## Partial weapon overrides

The inspector also recognizes bounded local overrides such as:

```yaml
items:
  - type: STR_PISTOL
    accuracySnap: 61
```

The local source does not repeat `battleType`. The inspector edits the local scalar; the selected OXCE master and dependencies determine the effective entity.

## Build the extension

Run these commands from this extension package directory with Node.js 22 or later and Python 3:

```text
npm ci --ignore-scripts --no-audit --no-fund
npm run package:vsix
npm run verify:vsix
```

The output is `dist/oxce-mod-studio-0.0.1.vsix`. Packaging checks the actual archive entries, legal notices, manifest and browser bundle before replacing an earlier verified output. An unexpected archive file causes the build to fail and preserves the previous package.

## Edit and troubleshoot

Once the extension is installed in a compatible VS Code browser host, open a `.rul` file and run **OXCE Mod Studio: Open Weapon Inspector** from the Command Palette. Change an existing scalar field, then save the source document. Ordinary source editing remains available for all rules. Reopen the inspector after editing the same document elsewhere; a stale inspector refuses to overwrite a newer source version.

Associate `*.rul` with the YAML language and install a YAML language provider for syntax diagnostics in the Problems panel. The public browser qualification uses the official `redhat.vscode-yaml` 2.0.0 release with its VSIX digest verified. It disables automatic schema-store lookup because generic YAML syntax checks do not establish OXCE rule semantics.

Use **OXCE Mod Studio: Attach OXCE Engine Evidence** to attach compatible compile-observer JSONL, then reopen the inspector. The inspector labels source, editor diagnostics and attached engine evidence separately. A clean YAML Problems panel is not a gameplay test.

## Browser qualification

The repository workflow `studio-workspace-rdte.yml` builds the VSIX, tests an intentionally contaminated package, and loads the extracted package into an actual VS Code Web host. It edits the public Signal Frontier ruleset through the inspector, checks virtual-workspace save/readback, rejects a stale edit, and restores the exact source. It also introduces a YAML syntax error, checks the installed provider's diagnostics and visible Problems panel, and restores valid source.

The workflow retains logs, package/source archives and screenshots. Those checks cover the tested browser host and virtual workspace. Installation in another host, persistent workspace storage and running the native game require their own checks.

## Product principles exercised

1. canonical source remains authoritative;
2. canonical IDs stay visible;
3. structured edits are bounded and inspectable;
4. unknown fields survive;
5. evidence origin is explicit;
6. raw YAML remains first-class;
7. master/dependency inheritance is not flattened into duplicated local source;
8. the web extension works in a virtual workspace rather than requiring a local desktop toolchain.

## Run from the editor

Play in Studio, Debug in Studio, Validate in Studio and Open Standalone Workshop are command-palette actions. Configure the trusted HTTPS `oxceModStudio.workshopUrl` in user settings. The embedded panel remains hidden until the actual workshop acknowledges the saved source identity and requested mode over a dedicated message port. Only one bound embedded session at a time; save and close it before changing mode or revision. No source bytes or credentials in the fragment. Browser storage may be partitioned. Native process launch, live build service, actual VS Code frame/audio/persistence acceptance and complete gameplay remain open.
