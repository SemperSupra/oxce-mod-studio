import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxce-install-test-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(dir, '.vscode/extensions'), { recursive: true });
  const vsix = '.vscode/extensions/oxce-ruleset-web-0.1.0.vsix';
  fs.copyFileSync(path.join(root, vsix), path.join(dir, vsix));
  const visual = '.vscode/extensions/visual-editors-web-0.1.0.vsix';
  fs.copyFileSync(path.join(root, visual), path.join(dir, visual));
  const studio = path.join(dir, 'fixture-studio.vsix');
  fs.writeFileSync(studio, 'synthetic studio fixture');
  const script = fs.readFileSync(path.join(root, '.devcontainer/install-oxce-studio.sh'), 'utf8')
    .replace('2b4e0c2b285e37ab05bd09f3b905678da7c8826987a46785d133d759f78bd4ca', sha(fs.readFileSync(studio)));
  fs.writeFileSync(path.join(dir, 'install.sh'), script);
  function executable(name, body) {
    fs.writeFileSync(path.join(bin, name), '#!/usr/bin/env bash\nset -eu\n' + body, { mode: 0o755 });
  }
  executable('curl', `
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-o" ]; then
    if [ "\${BAD_DOWNLOAD:-}" = 1 ]; then printf bad > "$2"; else cp "$TEST_DIR/fixture-studio.vsix" "$2"; fi
    exit 0
  fi
  shift
done
exit 2
`);
  executable('code', `
if [ "$1" = "--install-extension" ]; then
  case "$2" in
    redhat.vscode-yaml) id=redhat.vscode-yaml@1.24.0 ;;
    */oxce-ruleset-web-0.1.0.vsix) id=sempersupra.oxce-ruleset-web@0.1.0 ;;
    */studio.vsix) id=sempersupra.oxce-mod-studio@0.0.1 ;;
    */visual-editors-web-0.1.0.vsix) id=sempersupra.visual-editors-web@0.1.0 ;;
    *) exit 3 ;;
  esac
  printf '%s\\n' "$id" >> "$TEST_DIR/installed"
elif [ "$1" = "--list-extensions" ]; then
  if [ "\${MISSING_EXTENSION:-}" = 1 ]; then printf 'redhat.vscode-yaml@1.24.0\\n'; else cat "$TEST_DIR/installed"; fi
else
  exit 4
fi
`);
  const git = spawnSync('git', ['init', '-q'], { cwd: dir });
  assert.equal(git.status, 0);
  const run = (extra = {}) => spawnSync('bash', ['install.sh'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, TEST_DIR: dir, ...extra }
  });
  const installed = () => fs.existsSync(path.join(dir, 'installed')) ? fs.readFileSync(path.join(dir, 'installed'), 'utf8').trim().split('\n') : [];
  return { dir, vsix, run, installed, close: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('installs YAML, Ruleset Web, Studio and Visual Editors in order', () => {
  const f = fixture();
  try {
    const r = f.run();
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(f.installed(), ['redhat.vscode-yaml@1.24.0', 'sempersupra.oxce-ruleset-web@0.1.0', 'sempersupra.oxce-mod-studio@0.0.1', 'sempersupra.visual-editors-web@0.1.0']);
  } finally { f.close(); }
});

test('rejects a corrupt bundled VSIX before installing', () => {
  const f = fixture();
  try {
    fs.writeFileSync(path.join(f.dir, f.vsix), 'corrupt');
    const r = f.run();
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Ruleset Web VSIX digest mismatch/);
    assert.deepEqual(f.installed(), []);
  } finally { f.close(); }
});

test('rejects a corrupt Studio download before installing', () => {
  const f = fixture();
  try {
    const r = f.run({ BAD_DOWNLOAD: '1' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Studio VSIX digest mismatch/);
    assert.deepEqual(f.installed(), []);
  } finally { f.close(); }
});

test('fails when VS Code does not report installed extensions', () => {
  const f = fixture();
  try {
    const r = f.run({ MISSING_EXTENSION: '1' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /did not report/);
  } finally { f.close(); }
});
