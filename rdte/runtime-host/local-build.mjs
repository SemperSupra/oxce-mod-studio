/* SPDX-License-Identifier: GPL-3.0-or-later
 * Import a Mod Studio build bundle (the output of build-content.mjs, zipped)
 * from local bytes, verify it completely, and materialize the exact inputs
 * prepareRuntime consumes for the shipped release. No verification is
 * skipped or weakened: every object is hash-checked against its manifest
 * entry, both manifest trees are recomputed, the pipeline receipt is bound
 * to the build by digest, and snapshot/build identity must agree. The
 * imported snapshot is labeled origin 'local-import'; it never enters the
 * stored working copy and is never the qualified release.
 */
import { unpackZip } from './portable-files.mjs';
import { sha256, verifyFiles, fileTreeHash } from './runtime-host.mjs';

const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const OBJECT_URL = /^objects\/([a-f0-9]{64})(?:\.bin)?$/;
const decoder = new TextDecoder('utf-8', { fatal: true });

function fail(message) { throw new Error('Local build bundle: ' + message); }
function parseManifest(bytes, name) {
  try { return JSON.parse(decoder.decode(bytes)); }
  catch { fail(name + ' is not valid UTF-8 JSON'); }
}
function repositoryKey(value) {
  if (typeof value !== 'string') fail('The bundle repository identity is invalid');
  let url;
  try { url = new URL(value); } catch { fail('The bundle repository identity is invalid'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    fail('The bundle repository identity must be an HTTPS URL without credentials');
  }
  return url.href.replace(/\/$/, '');
}
function checkEntry(entry, what) {
  if (!entry || typeof entry.path !== 'string' || !HASH.test(entry.sha256) ||
      !Number.isSafeInteger(entry.size) || entry.size < 0 || typeof entry.url !== 'string') {
    fail(`An invalid file entry appears in the ${what}`);
  }
  const addressed = OBJECT_URL.exec(entry.url);
  if (!addressed || addressed[1] !== entry.sha256) {
    fail(`A ${what} entry is not addressed by its own digest: ${entry.path}`);
  }
}
async function materialize(entries, byPath, what) {
  const files = [];
  for (const entry of entries) {
    const bytes = byPath.get(entry.url);
    if (!bytes) fail(`The bundle is missing an object listed in the ${what}: ${entry.url}`);
    files.push({ path: entry.path, sha256: entry.sha256, size: entry.size, bytes });
  }
  try { return await verifyFiles(files); }
  catch (error) { fail(`The ${what} failed verification: ${error.message}`); }
}

/** Download bounds for the local-build URL import. A real bundle is
 * ~13 MB; the byte cap only bounds memory against a hostile or broken
 * server, and the timeout bounds a stalled one. */
export const LOCAL_BUILD_MAX_BYTES = 256 * 1024 * 1024;
export const LOCAL_BUILD_FETCH_TIMEOUT_MS = 120_000;

/** Read a response body stream to bytes, failing as soon as the running
 * total passes maxBytes so an oversized download never fully materializes
 * in memory. A total of exactly maxBytes succeeds. */
export async function readBoundedBytes(body, maxBytes = LOCAL_BUILD_MAX_BYTES) {
  if (!body || typeof body.getReader !== 'function') fail('The download did not provide a readable body');
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* the read is already being abandoned */ }
      fail(`The bundle exceeds the download limit of ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

/** Fetch a bundle from an HTTPS URL with a timeout, a byte cap and
 * redirect control. Redirects are followed, but the final URL must still
 * be HTTPS, a declared Content-Length over the cap is rejected before
 * the body is read, and the body itself is read with readBoundedBytes
 * under an AbortController that spans headers and body. Credentials are
 * never sent. */
export async function fetchLocalBundle(url, { fetchImpl = globalThis.fetch,
    timeoutMs = LOCAL_BUILD_FETCH_TIMEOUT_MS, maxBytes = LOCAL_BUILD_MAX_BYTES } = {}) {
  let target;
  try { target = new URL(String(url)); } catch { fail('The bundle URL is invalid'); }
  if (target.protocol !== 'https:') fail('Local build URLs must use HTTPS');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(target.href, { credentials: 'omit', redirect: 'follow', signal: controller.signal });
    if (!response.ok) fail(`The bundle could not be downloaded (${response.status})`);
    let finalProtocol = null;
    try { finalProtocol = new URL(response.url || target.href).protocol; } catch { /* handled below */ }
    if (finalProtocol !== 'https:') fail('The bundle download redirected away from HTTPS');
    const declared = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      fail(`The bundle exceeds the download limit of ${maxBytes} bytes`);
    }
    return await readBoundedBytes(response.body, maxBytes);
  } catch (error) {
    if (error?.name === 'AbortError') fail('The bundle download timed out');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Verify ZIP bytes as a build bundle and return the launch inputs:
 * { snapshot, build, pipelineReceipt, stagedFiles }. The snapshot matches
 * the RepositoryWorkspace.snapshot() shape with origin 'local-import'. */
export async function importLocalBuild(zipBytes) {
  if (!(zipBytes instanceof Uint8Array)) fail('Expected the bundle as bytes');
  let entries;
  try { entries = await unpackZip(zipBytes); }
  catch (error) { fail('The file is not a readable bundle ZIP: ' + error.message); }
  const byPath = new Map(entries.map(file => [file.path, file.bytes]));
  for (const path of byPath.keys()) {
    if (path !== 'source-snapshot.json' && path !== 'game-build.json' && !path.startsWith('objects/')) {
      fail('Unexpected file at the bundle root: ' + path +
        ' (a bundle contains only source-snapshot.json, game-build.json and objects/)');
    }
  }
  const snapshotBytes = byPath.get('source-snapshot.json');
  const buildBytes = byPath.get('game-build.json');
  if (!snapshotBytes) fail('The bundle has no source-snapshot.json');
  if (!buildBytes) fail('The bundle has no game-build.json');
  const manifest = parseManifest(snapshotBytes, 'source-snapshot.json');
  const build = parseManifest(buildBytes, 'game-build.json');

  if (manifest?.schema !== 1 || typeof manifest.projectId !== 'string' || !manifest.projectId ||
      !COMMIT.test(manifest.commit) || !Number.isSafeInteger(manifest.generation) || manifest.generation < 0 ||
      !HASH.test(manifest.treeSha256) || !Array.isArray(manifest.files) || !manifest.files.length) {
    fail('The source snapshot manifest is unsupported or incomplete');
  }
  const repository = repositoryKey(manifest.repository);
  if (build?.format !== 'oxce-mod-studio/runtime-content/v0.1') fail('The game build format is unsupported');
  if (build.projectId !== manifest.projectId) fail('The snapshot and the game build name different projects');
  if (build.source?.commit !== manifest.commit || build.source?.treeSha256 !== manifest.treeSha256 ||
      build.source?.generation !== manifest.generation ||
      typeof build.source?.repository !== 'string' || repositoryKey(build.source.repository) !== repository) {
    fail('The snapshot and the game build disagree about the source revision');
  }
  if (!HASH.test(build.projectSha256) || !HASH.test(build.contentTreeSha256) ||
      !HASH.test(build.archive?.sha256) || !Number.isSafeInteger(build.archive?.size) || build.archive.size < 0 ||
      !Number.isSafeInteger(build.pipeline?.exitCode) || !HASH.test(build.pipeline?.receiptSha256) ||
      typeof build.pipeline?.missionSourceGate !== 'string' ||
      !HASH.test(build.pipelineReceipt?.sha256) || !Number.isSafeInteger(build.pipelineReceipt?.size) ||
      build.pipelineReceipt.size < 0 || typeof build.pipelineReceipt?.url !== 'string' ||
      !Array.isArray(build.files) || !build.files.length) {
    fail('The game build manifest is incomplete');
  }
  const receiptAddress = OBJECT_URL.exec(build.pipelineReceipt.url);
  if (!receiptAddress || receiptAddress[1] !== build.pipelineReceipt.sha256) {
    fail('The pipeline receipt is not addressed by its own digest');
  }
  for (const entry of manifest.files) checkEntry(entry, 'source snapshot');
  for (const entry of build.files) checkEntry(entry, 'game build');

  const sourceFiles = await materialize(manifest.files, byPath, 'source snapshot');
  if (await fileTreeHash(sourceFiles) !== manifest.treeSha256) fail('The source snapshot tree digest differs from its files');
  const descriptor = sourceFiles.find(file => file.path === 'modstudio.project.json');
  if (!descriptor) fail('The source snapshot has no modstudio.project.json');
  if (descriptor.sha256 !== build.projectSha256) fail('The project descriptor differs from the built descriptor');

  const stagedFiles = await materialize(build.files, byPath, 'game build');
  if (await fileTreeHash(stagedFiles) !== build.contentTreeSha256) fail('The staged content tree digest differs from its files');

  const pipelineReceipt = byPath.get(build.pipelineReceipt.url);
  if (!pipelineReceipt) fail('The bundle is missing the pipeline receipt: ' + build.pipelineReceipt.url);
  if (pipelineReceipt.length !== build.pipelineReceipt.size ||
      await sha256(pipelineReceipt) !== build.pipelineReceipt.sha256) {
    fail('The pipeline receipt does not match its manifest entry');
  }
  if (build.pipelineReceipt.sha256 !== build.pipeline.receiptSha256) {
    fail('The pipeline receipt is not the receipt the build names');
  }

  const referenced = new Set([...manifest.files, ...build.files].map(entry => entry.url));
  referenced.add(build.pipelineReceipt.url);
  for (const path of byPath.keys()) {
    if (path.startsWith('objects/') && !referenced.has(path)) fail('The bundle contains an unlisted object: ' + path);
  }

  const snapshot = { schema: 1, projectId: manifest.projectId, repository: manifest.repository,
    commit: manifest.commit, generation: manifest.generation, treeSha256: manifest.treeSha256,
    origin: 'local-import', gitOperations: 'NOT_PROVIDED', dirty: manifest.dirty === true,
    files: sourceFiles };
  return { snapshot, build, pipelineReceipt, stagedFiles };
}

// Hold the workshop lock from the start of file/URL acquisition until the
// library has refreshed. Keep the last good bundle if verification fails.
export function createBundleLoader() {
  let busy = false;
  return {
    get busy() { return busy; },
    async load(read, accept) {
      if (busy) throw new Error('Already opening a build bundle.');
      busy = true;
      try {
        const loaded = await importLocalBuild(await read());
        await accept({ ...loaded, saveRoot: 'local.' + loaded.build.contentTreeSha256.slice(0, 40) });
      } finally { busy = false; }
    }
  };
}

export function campaignStorage(root, id, engineId, local) {
  const namespace = root + '.' + id;
  return {
    namespace,
    preferences: local ? 'settings.local.' + engineId + '.' + namespace.slice('local.'.length) : 'settings.' + engineId + '.' + id
  };
}

export async function savesForExport(key, sessionKey, session, latestCapture, readStored) {
  if (key === sessionKey) {
    if (session && ['running', 'ready'].includes(session.state)) return (await session.capture()).saves;
    if (latestCapture) return latestCapture.saves;
  }
  return readStored(key);
}
