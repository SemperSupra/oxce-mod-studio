// GitHub transport for ordinary repository bytes. Authentication belongs to the
// host: no token is persisted, returned in snapshots, or included in this module.
import { sourcePath, sha256 } from './index.mjs';

const OID = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const MAX_FILES = 4096;
const MAX_BYTES = 128 * 1024 * 1024;
const MAX_BLOB = 8 * 1024 * 1024;
const MAX_RESPONSE = 12 * 1024 * 1024;
const encoder = new TextEncoder();

export class GitHubTransportError extends Error {
  constructor(message, code, status = null) {
    super(message); this.name = 'GitHubTransportError'; this.code = code; this.status = status;
  }
}
function oid(value) {
  if (!OID.test(value)) throw new Error('An exact 40-character Git object ID is required');
  return value;
}
function branchName(value) {
  if (typeof value !== 'string' || value.length > 255 || !value || value === 'HEAD' ||
      value.startsWith('refs/') || value.startsWith('-') || /[\s~^:?*\[\\\u0000-\u001f]/u.test(value) ||
      value.includes('..') || value.includes('@{') || value.endsWith('.') ||
      value.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock'))) {
    throw new Error('Expected an unqualified Git branch name');
  }
  return value;
}
function base64(bytes) {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 32768) binary += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(binary);
}
function decodeBase64(value) {
  if (typeof value !== 'string' || value.length > MAX_RESPONSE) throw new Error('Invalid Git blob encoding');
  const clean = value.replace(/[\r\n]/g, '');
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(clean)) throw new Error('Invalid Git blob encoding');
  return Uint8Array.from(atob(clean), char => char.charCodeAt(0));
}
async function gitBlob(bytes) {
  const header = encoder.encode(`blob ${bytes.byteLength}\0`), input = new Uint8Array(header.length + bytes.length);
  input.set(header); input.set(bytes, header.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', input))].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function boundedJson(response) {
  if (Number(response.headers.get('content-length')) > MAX_RESPONSE) throw new Error('Git response budget exceeded');
  const reader = response.body.getReader(), chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE) { await reader.cancel(); throw new Error('Git response budget exceeded'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
function checkPaths(paths) {
  const folded = new Set();
  for (const path of paths) {
    sourcePath(path); const key = path.toLowerCase();
    if (folded.has(key)) throw new Error('Case-folding or duplicate Git path collision');
    folded.add(key);
  }
  for (const name of folded) {
    const parts = name.split('/');
    for (let n = 1; n < parts.length; n++) if (folded.has(parts.slice(0, n).join('/'))) throw new Error('Git file/directory collision');
  }
}

/** Host supplies an ephemeral token callback when authenticated access is needed. */
export function createGitHubRepository({ owner, repo, getAccessToken, fetchImpl = globalThis.fetch }) {
  for (const value of [owner, repo]) if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(value)) throw new Error('Invalid GitHub repository identity');
  if (getAccessToken != null && typeof getAccessToken !== 'function') throw new TypeError('Authentication must be a session callback');
  if (typeof fetchImpl !== 'function') throw new TypeError('Fetch is unavailable');
  const repository = `https://github.com/${owner}/${repo}`;
  const prefix = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  async function request(path, { mutation = false, body } = {}) {
    let token;
    try { token = getAccessToken ? await getAccessToken({ repository, operation: mutation ? 'write' : 'read' }) : null; }
    catch { throw new GitHubTransportError('GitHub authentication is unavailable', 'AUTH_UNAVAILABLE'); }
    if (token != null && (typeof token !== 'string' || !token || /[\r\n]/.test(token))) throw new GitHubTransportError('Invalid authentication session', 'AUTH_UNAVAILABLE');
    if (mutation && !token) throw new GitHubTransportError('An authenticated host session is required to commit', 'AUTH_REQUIRED');
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetchImpl('https://api.github.com' + path, { method: mutation ? 'POST' : 'GET', headers,
        ...(body ? { body: JSON.stringify(body) } : {}), credentials: 'omit', redirect: 'error',
        cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) });
    } catch {
      throw new GitHubTransportError(mutation ? 'Commit outcome is unknown; inspect the branch before retrying' : 'GitHub could not be reached',
        mutation ? 'MUTATION_OUTCOME_UNKNOWN' : 'NETWORK_UNAVAILABLE');
    } finally { token = null; delete headers.Authorization; }
    if (response.redirected) throw new GitHubTransportError('Unexpected GitHub redirect refused', mutation ? 'MUTATION_OUTCOME_UNKNOWN' : 'REDIRECT_REFUSED');
    if (!response.ok) throw new GitHubTransportError(mutation ? 'GitHub refused the commit; inspect branch and permissions' : 'GitHub refused the repository read',
      mutation && response.status >= 500 ? 'MUTATION_OUTCOME_UNKNOWN' : 'REQUEST_REJECTED', response.status);
    let data;
    try { data = await boundedJson(response); }
    catch { throw new GitHubTransportError(mutation ? 'Commit response is incomplete; inspect the branch before retrying' : 'Invalid or oversized GitHub response',
      mutation ? 'MUTATION_OUTCOME_UNKNOWN' : 'INVALID_RESPONSE'); }
    if (Array.isArray(data.errors) && data.errors.length) throw new GitHubTransportError('GitHub rejected the commit; refresh the branch and review its permissions or rules', 'COMMIT_REJECTED');
    return data;
  }
  async function resolveBranch(branch) {
    branchName(branch);
    const ref = await request(prefix + '/git/ref/heads/' + branch.split('/').map(encodeURIComponent).join('/'));
    if (ref.ref !== 'refs/heads/' + branch || ref.object?.type !== 'commit') throw new Error('Git branch identity differs from the requested branch');
    return { repository, branch, commit: oid(ref.object.sha) };
  }
  async function readSnapshot({ commit, roots = [''] }) {
    oid(commit);
    if (!Array.isArray(roots) || !roots.length || roots.length > MAX_FILES) throw new Error('Invalid source roots');
    roots = [...new Set(roots.map(root => root === '' ? root : sourcePath(root)))];
    const commitObject = await request(prefix + '/git/commits/' + commit);
    if (commitObject.sha !== commit) throw new Error('Returned Git commit differs from the requested revision');
    const treeId = oid(commitObject.tree?.sha);
    const tree = await request(prefix + '/git/trees/' + treeId + '?recursive=1');
    if (tree.sha !== treeId || tree.truncated || !Array.isArray(tree.tree)) throw new Error('A complete exact Git tree is required');
    const selected = tree.tree.filter(entry => roots.some(root => root === '' || entry.path === root || entry.path.startsWith(root + '/')));
    for (const root of roots) if (root && !selected.some(entry => entry.path === root || entry.path.startsWith(root + '/'))) throw new Error('Requested source root is missing');
    const blobs = selected.filter(entry => entry.type !== 'tree');
    if (!blobs.length || blobs.length > MAX_FILES) throw new Error('Git source file budget exceeded');
    checkPaths(blobs.map(entry => entry.path));
    let size = 0;
    for (const blob of blobs) {
      if (blob.type !== 'blob' || !['100644', '100755'].includes(blob.mode)) throw new Error('Symlinks and submodules are not supported source files');
      oid(blob.sha);
      if (!Number.isSafeInteger(blob.size) || blob.size < 0 || blob.size > MAX_BLOB || (size += blob.size) > MAX_BYTES) throw new Error('Git source byte budget exceeded');
    }
    const files = [];
    // Sequential requests respect GitHub rate limits and bound transient memory.
    for (const entry of blobs.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
      const blob = await request(prefix + '/git/blobs/' + entry.sha);
      if (blob.sha !== entry.sha || blob.encoding !== 'base64' || blob.size !== entry.size) throw new Error('Git blob metadata mismatch');
      const bytes = decodeBase64(blob.content);
      if (bytes.length !== entry.size || await gitBlob(bytes) !== entry.sha) throw new Error('Git blob bytes do not match the pinned object');
      files.push({ path: entry.path, bytes, baseBlobSha1: entry.sha });
    }
    return { repository, commit, gitTreeSha1: treeId, origin: 'github-git-objects', files };
  }
  async function createCommit({ branch, expectedHeadOid, changes, message }) {
    branchName(branch); oid(expectedHeadOid);
    if (!message || typeof message.headline !== 'string' || !message.headline.trim() || message.headline.length > 256 || /[\r\n]/.test(message.headline) ||
        (message.body != null && (typeof message.body !== 'string' || message.body.length > 10000))) throw new Error('A bounded commit message is required');
    if (!Array.isArray(changes) || !changes.length || changes.length > MAX_FILES) throw new Error('A bounded nonempty change set is required');
    // Copy everything before awaiting authentication or hashing: the host reviews
    // one concrete payload, and later editor mutations cannot change that payload.
    const frozen = changes.map(change => ({ path: sourcePath(change.path), deleted: change.deleted === true,
      sha256: change.sha256, bytes: change.deleted === true ? null : change.bytes instanceof Uint8Array ? change.bytes.slice() : null }));
    const frozenMessage = { headline: message.headline, ...(message.body == null ? {} : { body: message.body }) };
    checkPaths(frozen.map(change => change.path));
    const additions = [], deletions = []; let size = 0;
    for (const change of frozen) {
      if (change.deleted) { deletions.push({ path: change.path }); continue; }
      if (!change.bytes || !HASH.test(change.sha256) || change.bytes.byteLength > MAX_BLOB || (size += change.bytes.byteLength) > MAX_BLOB) throw new Error('Commit byte budget or source hash is invalid');
      if (await sha256(change.bytes) !== change.sha256) throw new Error('Commit source bytes changed since review');
      additions.push({ path: change.path, contents: base64(change.bytes) });
    }
    const result = await request('/graphql', { mutation: true, body: {
      query: 'mutation StudioCommit($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid tree { oid } parents(first: 1) { nodes { oid } } } ref { target { oid } } } }',
      variables: { input: { branch: { repositoryNameWithOwner: owner + '/' + repo, branchName: branch },
        expectedHeadOid, message: frozenMessage, fileChanges: { additions, deletions } } },
    } });
    const created = result.data?.createCommitOnBranch, commit = created?.commit;
    if (!OID.test(commit?.oid) || !OID.test(commit?.tree?.oid) || commit?.parents?.nodes?.[0]?.oid !== expectedHeadOid || !OID.test(created?.ref?.target?.oid)) {
      throw new GitHubTransportError('Commit result could not be verified; inspect the branch before retrying', 'MUTATION_OUTCOME_UNKNOWN');
    }
    return { repository, branch, commit: commit.oid, parent: expectedHeadOid, gitTreeSha1: commit.tree.oid,
      url: repository + '/commit/' + commit.oid, branchHeadOid: created.ref.target.oid,
      headMatchesCreatedCommit: created.ref.target.oid === commit.oid, localWorkingCopyUpdated: false };
  }
  return Object.freeze({ repository, resolveBranch, readSnapshot, createCommit });
}
