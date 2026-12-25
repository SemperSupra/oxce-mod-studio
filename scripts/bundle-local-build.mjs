/* SPDX-License-Identifier: GPL-3.0-or-later */
import { constants } from 'node:fs';
import { lstat, open, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { importLocalBuild } from '../rdte/runtime-host/local-build.mjs';
import { LIMITS, packZip, portablePath } from '../rdte/runtime-host/portable-files.mjs';
import { sha256 } from '../rdte/runtime-host/runtime-host.mjs';

const usage = 'node scripts/bundle-local-build.mjs --content <build-directory>/content --out <new-file>.zip';
const help = `Package a completed build-content.mjs output for the workshop.

  ${usage}

Choose a new ZIP filename in an existing directory. The bundle includes
source files. Review them before sharing. Nothing is uploaded or executed.
Open Local build in the workshop and select the ZIP under Bundle ZIP file.

The JSON receipt reports the build gate and ZIP digest. Exit 0 means the
bundle verified, 3 means a diagnostic bundle was written, 1 means failure.
Packaging never runs the game. See rdte/runtime-host/local-build.md for details.`;

async function checkDirectory(path) {
  for (let dir = path; dir !== dirname(dir); dir = dirname(dir)) {
    if (!(await lstat(dir)).isDirectory()) throw Error('Expected a directory without links at ' + dir);
  }
}

async function bundle(root, output) {
  portablePath(basename(output));
  if (!/\.zip$/i.test(output)) throw Error('Choose a new .zip file for --out');
  await checkDirectory(dirname(output));
  await checkDirectory(join(root, 'objects'));
  const files = [];
  let remaining = LIMITS.bytes;
  async function include(path) {
    const name = join(root, path);
    const stat = await lstat(name);
    if (!stat.isFile()) throw Error('Expected a regular file without links at ' + path);
    if (stat.size > remaining) throw Error('Bundle exceeds the 32 MiB workshop limit at ' + path);
    const handle = await open(name, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      // Read at most the checked size even if another process grows the file.
      const bytes = new Uint8Array(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
        if (!bytesRead) throw Error('File changed while packaging ' + path);
        offset += bytesRead;
      }
      if ((await handle.stat()).size !== stat.size) throw Error('File changed while packaging ' + path);
      remaining -= bytes.length;
      files.push({ path, bytes });
      return bytes;
    } finally { await handle.close(); }
  }
  async function manifest(path) {
    const bytes = await include(path);
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { throw Error('Expected valid UTF-8 JSON in ' + path); }
  }
  const source = await manifest('source-snapshot.json');
  const game = await manifest('game-build.json');
  // Never walk content/. Its logs, packaging intermediates and unlisted
  // objects are not inputs to a workshop bundle.
  const objects = new Set();
  for (const entries of [source?.files, game?.files, [game?.pipelineReceipt]]) {
    if (!Array.isArray(entries)) throw Error('Expected a files array in each manifest');
    for (const entry of entries) {
      const path = entry?.url;
      const address = typeof path === 'string' && /^objects\/([a-f0-9]{64})(?:\.bin)?$/.exec(path);
      if (!address || address[1] !== entry.sha256) throw Error('Expected a digest-addressed object URL');
      objects.add(path);
      if (objects.size + files.length > LIMITS.files) throw Error('Too many files for a workshop bundle');
    }
  }
  for (const path of objects) await include(path);
  const zip = new Uint8Array(await packZip(files).arrayBuffer());
  const { snapshot, build } = await importLocalBuild(zip);
  const { exitCode, missionSourceGate } = build.pipeline;
  const diagnostic = exitCode !== 0 || missionSourceGate !== 'PASS_RUNTIME_UNVERIFIED';
  const digest = await sha256(zip);
  await writeFile(output, zip, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ projectId: snapshot.projectId, commit: snapshot.commit, generation: snapshot.generation,
    contentTreeSha256: build.contentTreeSha256, sha256: digest, bytes: zip.length,
    sourceGate: missionSourceGate, pipelineExitCode: exitCode, diagnostic, runtime: 'NOT_RUN' }));
  if (diagnostic) process.exitCode = 3;
}

try {
  const { values } = parseArgs({ options: {
    content: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean', short: 'h' }
  } });
  if (values.help) console.log(help);
  else if (!values.content || !values.out) throw Error('Usage: ' + usage);
  else await bundle(resolve(values.content), resolve(values.out));
} catch (error) {
  console.error('Cannot package local build. ' + (error.code === 'EEXIST' ?
    'Output already exists. Choose a new ZIP filename.' : error.message));
  process.exitCode = 1;
}
