import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const output = join(root, 'dist', 'oxce-mod-studio-0.0.1.vsix');
mkdirSync(join(root, '.out'), { recursive: true });
mkdirSync(dirname(output), { recursive: true });
const temporary = mkdtempSync(join(root, '.out', 'vsix-'));
const candidate = join(temporary, 'candidate.vsix');

function execute(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited ${result.status ?? result.signal}`);
}

try {
  execute(process.execPath, [require.resolve('@vscode/vsce/vsce'), 'package', '--out', candidate]);
  execute('python3', [join(root, 'scripts', 'verify-vsix-package.py'), candidate, root]);
  // The final artifact is replaced only after independent archive verification.
  // Keep the previous verified package intact when packaging or verification fails.
  renameSync(candidate, output);
  console.log(`Verified VSIX ready: ${output}`);
} catch (error) {
  console.error(`VSIX package refused: ${error.message}`);
  process.exitCode = 1;
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
