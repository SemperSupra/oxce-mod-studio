/* SPDX-License-Identifier: GPL-3.0-or-later
 * node --experimental-vm-modules --test rdte/runtime-host/test/check-package-shell.mjs
 * Check the static shell before building WASM. Runtime-generated URLs (including
 * the engine factory blob) still require the browser replay.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { adapterFiles, hostFiles } from '../package-shell.mjs';

assert.ok(vm.SourceTextModule, 'Run node --experimental-vm-modules --test rdte/runtime-host/test/check-package-shell.mjs');
const shell = new Map();
for (const name of hostFiles)
  shell.set(name, await readFile(new URL('../' + name, import.meta.url), 'utf8'));
for (const name of adapterFiles)
  shell.set('workspace/' + name, await readFile(new URL('../../studio-git-transport/src/' + name, import.meta.url), 'utf8'));

function* references(name, source) {
  if (name.endsWith('.mjs')) {
    // Let V8 parse imports and re-exports without evaluating any browser code.
    const module = new vm.SourceTextModule(source, { identifier: name });
    for (const { specifier } of module.moduleRequests) yield specifier;
    for (const match of source.matchAll(/\bimport\s*\(\s*(['"])(.*?)\1\s*[,)]/g)) yield match[2];
  } else if (name.endsWith('.html')) {
    const tags = /<(script|img|link|a)\b[^>]*?\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    for (const [, tag, double, single, bare] of source.matchAll(tags)) {
      const ref = double ?? single ?? bare;
      if (tag.toLowerCase() === 'a' && /^(?:https?:|mailto:)/i.test(ref)) continue;
      yield ref;
    }
  } else if (name.endsWith('.webmanifest')) {
    for (const icon of JSON.parse(source).icons) yield icon.src;
  }
}

function checkShell(files) {
  const root = 'https://example.invalid/project/preview/';
  for (const entry of ['index.html', 'portable-project.html'])
    assert.ok(files.has(entry), 'Missing package entry point ' + entry);
  for (const [name, source] of files) {
    for (const ref of references(name, source)) {
      if (name.endsWith('.mjs'))
        assert.match(ref, /^\.\.?\//, name + ' needs a relative module URL for ' + ref);
      const url = new URL(ref, new URL(name, root));
      url.search = url.hash = '';
      const path = url.href.slice(root.length) || 'index.html';
      assert.ok(url.href.startsWith(root) && files.has(path),
        name + ' references ' + ref + ' outside the packaged shell. Check the URL and package-shell.mjs allowlists.');
    }
  }
}

test('workshop and project pages resolve using only the static package', () => checkShell(shell));

test('missing imports and HTML assets identify their referring files', () => {
  for (const [missing, diagnostic] of [
    ['local-build.mjs', /app\.mjs references \.\/local-build\.mjs/],
    ['cedar-core.mjs', /cedar-delivery\.mjs references \.\/cedar-core\.mjs/],
    ['portable-project-ui.mjs', /portable-project\.html references \.\/portable-project-ui\.mjs/],
    ['cairn-hero.png', /index\.html references \.\/cairn-hero\.png/]
  ]) {
    const incomplete = new Map(shell);
    incomplete.delete(missing);
    assert.throws(() => checkShell(incomplete), diagnostic);
  }
});

test('a missing lazy import is detected even if its code path never runs', () => {
  const incomplete = new Map(shell);
  incomplete.set('portable-project-ui.mjs', "if (false) import('./workspace/missing.mjs')");
  assert.throws(() => checkShell(incomplete), /portable-project-ui\.mjs references \.\/workspace\/missing\.mjs/);
});
