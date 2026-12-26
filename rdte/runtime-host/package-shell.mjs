/* SPDX-License-Identifier: GPL-3.0-or-later
 * Keep shipping opt-in. The preflight checks these same lists without building
 * the engines or copying any extra files out of the source tree.
 */
export const adapterFiles = ['index.mjs', 'indexeddb.mjs'];
export const hostFiles = [
  'index.html', 'app.mjs', 'local-build.mjs', 'styles.css', 'icon.svg', 'cairn-hero.png',
  'manifest.webmanifest', 'runtime-host.mjs', 'studio-launch-contract.mjs', 'touch-text-input.mjs',
  'cairn-globe.mjs', 'cairn-data.json', 'cairn-intro.mjs', 'stale-shell.mjs',
  'host-feedback.mjs', 'portable-project.html', 'portable-project-ui.mjs', 'portable-project.mjs',
  'portable-files.mjs', 'performance-trace.mjs', 'cedar-core.mjs', 'cedar-delivery.mjs'
];
