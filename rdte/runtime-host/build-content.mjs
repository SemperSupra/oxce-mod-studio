/* SPDX-License-Identifier: GPL-3.0-or-later
 * Runs the project's existing generator in an explicitly trusted executor.
 * It does not execute build scripts in the browser or replace engine semantics.
 */
import { readFile, writeFile, mkdir, realpath, lstat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { relativePath, readProject, sha256, verifyFiles, fileTreeHash } from './runtime-host.mjs';

const options = Object.fromEntries(process.argv.slice(2).reduce((entries, value, index, args) => {
  if (index % 2 === 0) {
    if (!value.startsWith('--') || args[index + 1] === undefined) throw new Error('Expected named option/value pairs');
    entries.push([value.slice(2), args[index + 1]]);
  }
  return entries;
}, []));
for (const name of ['project-root', 'source-list', 'repository', 'commit', 'out', 'trust-project']) {
  if (!options[name]) throw new Error(`Missing --${name}`);
}
if (options['trust-project'] !== 'yes') throw new Error('Build execution requires an explicitly trusted project');
const repo = new URL(options.repository);
if (repo.protocol !== 'https:' || repo.username || repo.password || repo.search || repo.hash) throw new Error('Repository identity must not contain credentials');
if (!/^[a-f0-9]{40}$/.test(options.commit)) throw new Error('Expected an exact Git commit');
const root = await realpath(options['project-root']);
const out = resolve(options.out);
const outputParent = await realpath(dirname(out));
const resolvedOut = resolve(outputParent, out.split(sep).at(-1));
if (resolvedOut === root || resolvedOut.startsWith(root + sep)) throw new Error('Build output must be outside source');
await mkdir(out); // refuse to reuse a partial or older output
const paths = JSON.parse(await readFile(options['source-list'], 'utf8'));
if (!Array.isArray(paths) || !paths.includes('modstudio.project.json')) throw new Error('Explicit source list must contain the project descriptor');

async function snapshot() {
  const files = [];
  for (const name of paths) {
    relativePath(name);
    const path = resolve(root, name), actual = await realpath(path);
    if (!actual.startsWith(root + sep) || actual !== path || !(await lstat(path)).isFile()) throw new Error('Source links and special files are unsupported');
    const bytes = new Uint8Array(await readFile(path));
    files.push({ path: name, bytes, sha256: await sha256(bytes) });
  }
  const verified = await verifyFiles(files);
  return { files: verified, treeSha256: await fileTreeHash(verified) };
}
async function run(command, args, label) {
  const stdout = createWriteStream(resolve(out, `${label}.stdout.log`));
  const stderr = createWriteStream(resolve(out, `${label}.stderr.log`));
  try {
    return await new Promise((ok, no) => {
      const child = spawn(command, args, { cwd: executionRoot, shell: false,
        env: { ...process.env, GOPROXY: 'off', GOSUMDB: 'off', GOTOOLCHAIN: 'local', GOWORK: 'off', GOENV: 'off', GOFLAGS: '' } });
      child.stdout.pipe(stdout); child.stderr.pipe(stderr);
      child.on('error', no);
      child.on('close', (code, signal) => signal ? no(new Error(`${label} stopped by ${signal}`)) : ok(code));
    });
  } finally { stdout.end(); stderr.end(); }
}
const before = await snapshot();
// Execute exactly the exported snapshot. Unlisted/untracked files in the caller's
// checkout must not influence globbing generators without entering its identity.
const executionRoot = resolve(out, 'source-execution');
await mkdir(executionRoot);
for (const file of before.files) {
  const target = resolve(executionRoot, file.path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, file.bytes, { flag: 'wx' });
}
const descriptor = before.files.find(file => file.path === 'modstudio.project.json');
const project = readProject(descriptor.bytes);
relativePath(project.build.pipeline);
if (!paths.includes(project.build.pipeline)) throw new Error('The build pipeline is outside the declared source snapshot');
const exported = options['snapshot-identity'] ? JSON.parse(await readFile(options['snapshot-identity'], 'utf8')) : null;
if (exported && (exported.repository !== repo.href.replace(/\/$/, '') || exported.commit !== options.commit ||
  exported.projectId !== project.id || exported.treeSha256 !== before.treeSha256 ||
  !Number.isSafeInteger(exported.generation) || exported.generation < 0 || typeof exported.dirty !== 'boolean')) {
  throw new Error('The exported Studio snapshot identity differs from the actual source input');
}
const identity = { repository: repo.href.replace(/\/$/, ''), commit: options.commit,
  generation: exported?.generation ?? 0, treeSha256: before.treeSha256 };
await writeFile(resolve(out, 'source-before.json'), JSON.stringify({ ...identity,
  files: before.files.map(({ path, sha256 }) => ({ path, sha256 })) }, null, 2) + '\n');
const stage = resolve(out, 'pipeline');
const exitCode = await run(options.python || 'python3', [resolve(executionRoot, project.build.pipeline), '--out', stage], 'source-pipeline');
await writeFile(resolve(out, 'build-execution.json'), JSON.stringify({ ...identity, exitCode,
  sourcePipeline: project.build.pipeline }, null, 2) + '\n');
if (![0, 3].includes(exitCode)) throw new Error(`Source build failed with exit ${exitCode}; raw evidence is preserved`);
const after = await snapshot();
if (after.treeSha256 !== before.treeSha256) throw new Error('Source changed during the build; the artifact is not bound to a stable snapshot');
for (const file of before.files) {
  const executedBytes = new Uint8Array(await readFile(resolve(executionRoot, file.path)));
  if (await sha256(executedBytes) !== file.sha256) throw new Error(`The build altered an input source file: ${file.path}`);
}
const content = resolve(out, 'content');
await mkdir(content);
const packer = fileURLToPath(new URL('./package-stage.py', import.meta.url));
const packExit = await run(options.python || 'python3', [packer, stage, content, resolve(executionRoot, 'modstudio.project.json')], 'package-stage');
if (packExit !== 0) throw new Error(`Staged artifact verification failed with exit ${packExit}`);
const packed = JSON.parse(await readFile(resolve(content, 'stage-files.json'), 'utf8'));
const sourceFiles = [];
for (const file of before.files) {
  const url = `objects/${file.sha256}`;
  try { await writeFile(resolve(content, url), file.bytes, { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const actual = new Uint8Array(await readFile(resolve(content, url)));
  if (await sha256(actual) !== file.sha256) throw new Error('Source object collision');
  sourceFiles.push({ path: file.path, sha256: file.sha256, size: file.bytes.length, url });
}
const snapshotManifest = { schema: 1, projectId: project.id, ...identity,
  origin: exported?.origin ?? 'trusted-source-build', gitOperations: 'NOT_PROVIDED', dirty: exported?.dirty ?? false, files: sourceFiles };
const build = { format: 'oxce-mod-studio/runtime-content/v0.1', projectId: project.id,
  source: identity, projectSha256: descriptor.sha256, archive: packed.archive,
  pipeline: { exitCode, receiptSha256: packed.pipelineReceipt.sha256, missionSourceGate: packed.missionSourceGate },
  contentTreeSha256: packed.contentTreeSha256, pipelineReceipt: packed.pipelineReceipt, files: packed.files };
await writeFile(resolve(content, 'source-snapshot.json'), JSON.stringify(snapshotManifest, null, 2) + '\n');
await writeFile(resolve(content, 'game-build.json'), JSON.stringify(build, null, 2) + '\n');
console.log(JSON.stringify({ source: identity, files: packed.files.length, archive: packed.archive,
  sourceGate: packed.missionSourceGate, exitCode, runtime: 'NOT_RUN' }, null, 2));
process.exitCode = exitCode; // diagnostic exit 3 remains diagnostic, never promoted to success
