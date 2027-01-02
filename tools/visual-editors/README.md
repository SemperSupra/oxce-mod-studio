# Visual Editors

A separate browser-first visual editing package. One UI and document model serve
a standalone SPA/PWA and a VS Code web extension. The project is experimental.
No production deployment or engine compatibility certification is implied.

## Build and run

Requires Node 24 and npm.

    npm ci
    npm run build
    npm test
    npm run serve

Open http://127.0.0.1:4173. The server serves only the built static files.
For a protected deployment, serve the contents of dist/web over HTTPS with the
approved Cabin access controls. The app keeps imported data in browser memory
until explicitly exported. It does not upload documents or cache them offline.

    npm run package

The VSIX is written to dist/visual-editors-web-0.1.2.vsix. Install it through a
compatible VS Code extension host's normal installation mechanism. Open a
*.visual.json project using Visual Editors, or run Visual Editors: New Project.
Use **Import asset** to bring in artwork, audio or an interface. Open **Export** for project and asset formats. **Frames and layers** opens on the Animation tab and can be expanded in Palette and Pixels. Changes to a project go through the VS Code
text document and use its save lifecycle. Export writes a separately selected
file. github.dev installation availability depends on the extension distribution
and host policy. No automatic installation is configured.

On the pixel or tile canvas, use the arrow keys to select a cell. Press Space or Enter to apply the selected tool. In Interface, arrow keys move the selected element. Hold Shift to move ten pixels.

## Editors

- Palette and indexed pixel editing with brush, erase, fill, pick and layers
- Frame duplication, removal, duration and playback
- Interface geometry and palette colors, with limited interface YAML import/export
- Tile painting, layered grid and illustrative 2.5D preview
- PCM16 WAV waveform, playback, trim and gain

Project files use the visual-editors/v1 JSON format. Indexed, non-interlaced PNG
with 1/2/4/8-bit indices is supported on import. PNG export uses 8-bit indexed
color and preserves palette entries. WAV import supports mono/stereo PCM16.
Other formats are rejected. PNG export flattens layers using the top nonzero
alpha index. Project export retains layers and frames.

Interface YAML import supports a plain interfaces list with type, parent,
elements, id, pos, size and color. The referenced parents must be present in
the same input. It rejects YAML aliases and tags. Preview inheritance is a
limited model, and background colors are illustrative. Export writes one
interface entry, preserving its other parsed fields and omitting unchanged
inherited elements. Comments and formatting are not preserved. Export to a
separate file and retain any required parent definitions. This is not a complete
OXCE loader or runtime renderer. Load an indexed PNG with the desired palette
before importing interface colors outside the default palette.

## PWA

The manifest and versioned service worker cache the application shell on HTTPS
or localhost. The first visit must finish online. Offline access does not bypass
Cabin authentication or grant access to workspace files. File import and export
remain explicit. Browser installation and file picker behavior vary by host.

## Browser test

Start npm run serve in another terminal. Install Chromium with
`npx playwright install chromium`, then run

    node tests/browser.smoke.mjs

Set CHROMIUM_PATH to use an existing compatible Chromium. The smoke checks
navigation, pixel edits, undo/redo, export, interface import and offline reload.
The container-only CONTAINER_NO_SANDBOX=1 option is intended for isolated test
containers where the browser sandbox is unavailable.

## Qualification limits

The UI has not been qualified against the pinned stock OXCE runtime, authenticated
github.dev, Codespaces, or a protected Cabin deployment. The standalone preview
is a visual aid. Test the actual host, file lifecycle and rollback before
production promotion. No production credentials are included.

Third-party notices are in THIRD_PARTY_NOTICES.txt.

## VS Code Web qualification

After packaging, install Chromium with Playwright and run

    npm run test:web
    npm run test:web -- --ui

The first test opens the packaged extension in the VS Code Web test host and
checks the custom editor and document save. The UI test drives the actual webview
through a local browser debugging connection, paints a pixel, then verifies
the saved document bytes. The standalone browser check exercises Undo and Redo. The test runner downloads the
pinned VS Code Web build if it is not already cached. VSCODE_TEST_WEB_DATA can
point to an existing test cache. PLAYWRIGHT_BROWSERS_PATH may select an existing
Chromium installation. Use the container-only sandbox option only in an
isolated test environment.
