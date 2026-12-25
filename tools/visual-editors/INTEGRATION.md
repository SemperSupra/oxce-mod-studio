# OXCE workspace integration

The source lives here as an independent visual-editing package. The qualified
web VSIX is checked in at .vscode/extensions/visual-editors-web-0.1.0.vsix.
The Codespaces post-attach script verifies its SHA-256 before installing it.
A matching installed version is reused on reattach. Open a *.visual.json file
with Visual Editors or run Visual Editors: New Project.

From this directory, with Node 24 and npm:

    npm ci
    npm test
    npm run verify:workspace

The verification rebuilds the shared UI, compares its files against the VSIX,
checks the pinned digest and exercises the installer with synthetic host commands.
The browser acceptance commands are in README.md. Repack with npm run package
when changing the extension. A new VSIX requires a new digest, version and
qualification record, followed by both host tests. Do not overwrite an existing
version with different bytes.

## Online hosts

Codespaces runs .devcontainer/install-oxce-studio.sh on attachment. A working
VS Code CLI and access to the existing Studio release and YAML extension are
required. Restart or reattach an existing codespace to run it.

Plain github.dev does not run devcontainer commands. Use the Extensions view to
install an available web-compatible distribution or the host's supported VSIX
installation option where offered. Repository recommendations do not install
this unpublished extension automatically. Marketplace publication requires a
separate reviewed release.

## Standalone

Run npm run build and serve dist/web over HTTPS on an admitted Cabin host.
The same bundle includes the PWA manifest and service worker. Authentication,
deployment and rollback belong to the hosting owner. No production route is
created by this source integration.

The UI and YAML adapter are experimental. Runtime agreement with the pinned
stock engine and authenticated online host acceptance remain separate checks.
