import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGitHubRepository } from '../src/github.mjs';
import { sha256 } from '../src/index.mjs';

const encode = value => new TextEncoder().encode(value);
const hex = digit => digit.repeat(40);
const commit = hex('a'), tree = hex('b'), next = hex('c');
const bytes = Uint8Array.of(0, 255, 13, 10, 128);
const blobId = value => createHash('sha1').update(`blob ${value.byteLength}\0`).update(value).digest('hex');
const blob = blobId(bytes), requests = [];
const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
function reader(overrides = {}) {
  return createGitHubRepository({ owner: 'Example', repo: 'Project', fetchImpl: async (url, options) => {
    requests.push({ url, options });
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store'); assert.equal(options.headers.Authorization, undefined);
    if (url.endsWith('/git/ref/heads/topic/sf')) return reply({ ref: 'refs/heads/topic/sf', object: { type: 'commit', sha: commit } });
    if (url.endsWith('/git/commits/' + commit)) return reply({ sha: commit, tree: { sha: tree }, ...overrides.commit });
    if (url.endsWith('/git/trees/' + tree + '?recursive=1')) return reply({ sha: tree, truncated: false,
      tree: [{ path: 'source/binary.bin', type: 'blob', mode: '100644', sha: blob, size: bytes.length }], ...overrides.tree });
    if (url.endsWith('/git/blobs/' + blob)) return reply({ sha: blob, size: bytes.length, encoding: 'base64', content: Buffer.from(bytes).toString('base64'), ...overrides.blob });
    throw new Error('Unexpected request');
  } });
}
const snapshot = await reader().readSnapshot({ commit, roots: ['source'] });
assert.deepEqual(snapshot.files[0].bytes, bytes); assert.equal(snapshot.files[0].baseBlobSha1, blob);
assert.equal(snapshot.repository, 'https://github.com/Example/Project'); assert.equal(snapshot.commit, commit);
assert.equal((await reader().resolveBranch('topic/sf')).commit, commit);
await assert.rejects(() => reader({ commit: { sha: next } }).readSnapshot({ commit }), /commit differs/);
await assert.rejects(() => reader({ tree: { truncated: true } }).readSnapshot({ commit }), /complete exact/);
await assert.rejects(() => reader({ blob: { content: Buffer.from([1, 2, 3, 4, 5]).toString('base64') } }).readSnapshot({ commit }), /pinned object/);
await assert.rejects(() => reader().readSnapshot({ commit, roots: ['missing'] }), /root is missing/);
await assert.rejects(() => reader({ tree: { tree: [{ path: 'source/link', type: 'blob', mode: '120000', sha: blob, size: bytes.length }] } }).readSnapshot({ commit }), /Symlinks/);
await assert.rejects(() => reader({ tree: { tree: [
  { path: 'source/File', type: 'blob', mode: '100644', sha: blob, size: bytes.length },
  { path: 'source/file', type: 'blob', mode: '100644', sha: blob, size: bytes.length },
] } }).readSnapshot({ commit }), /collision/);
await assert.rejects(() => reader().resolveBranch('x?token=bad'), /branch name/);
assert.throws(() => createGitHubRepository({ owner: 'Example@evil.invalid', repo: 'Project' }), /identity/);

const reviewed = { path: 'source/binary.bin', bytes: bytes.slice(), sha256: await sha256(bytes) };
let mutation, authenticatedCalls = 0;
const writer = createGitHubRepository({ owner: 'Example', repo: 'Project',
  getAccessToken: async ({ repository, operation }) => {
    assert.equal(repository, 'https://github.com/Example/Project'); assert.equal(operation, 'write');
    reviewed.bytes.fill(99); // Simulate a later editor write while authentication waits.
    return 'TEST_SESSION_TOKEN_NOT_A_CREDENTIAL';
  },
  fetchImpl: async (url, options) => {
    authenticatedCalls++; assert.equal(url, 'https://api.github.com/graphql');
    assert.equal(options.headers.Authorization, 'Bearer TEST_SESSION_TOKEN_NOT_A_CREDENTIAL');
    assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
    mutation = JSON.parse(options.body);
    return reply({ data: { createCommitOnBranch: { commit: { oid: next, tree: { oid: tree }, parents: { nodes: [{ oid: commit }] } }, ref: { target: { oid: next } } } } });
  },
});
const result = await writer.createCommit({ branch: 'topic/sf', expectedHeadOid: commit, changes: [reviewed], message: { headline: 'Review binary source' } });
assert.equal(mutation.variables.input.expectedHeadOid, commit);
assert.equal(mutation.variables.input.branch.branchName, 'topic/sf');
assert.deepEqual(Buffer.from(mutation.variables.input.fileChanges.additions[0].contents, 'base64'), Buffer.from(bytes));
assert.equal(result.parent, commit); assert.equal(result.commit, next); assert.equal(result.localWorkingCopyUpdated, false);
assert.equal(authenticatedCalls, 1); assert(!JSON.stringify(result).includes('TEST_SESSION'));
await assert.rejects(() => writer.createCommit({ branch: 'topic/sf', expectedHeadOid: commit, changes: [reviewed], message: { headline: 'Changed since review' } }), /changed since review/);
assert.equal(authenticatedCalls, 1);
await assert.rejects(() => reader().createCommit({ branch: 'topic/sf', expectedHeadOid: commit, changes: [{ ...reviewed, bytes }], message: { headline: 'No session' } }), error => error.code === 'AUTH_REQUIRED');

let failures = 0;
const failing = createGitHubRepository({ owner: 'Example', repo: 'Project', getAccessToken: async () => 'TEST_SESSION', fetchImpl: async () => { failures++; throw new Error('do not expose credentials or body'); } });
await assert.rejects(() => failing.createCommit({ branch: 'topic/sf', expectedHeadOid: commit, changes: [{ ...reviewed, bytes }], message: { headline: 'Unknown result' } }), error => error.code === 'MUTATION_OUTCOME_UNKNOWN' && !error.message.includes('credentials'));
assert.equal(failures, 1); // Mutations are never retried automatically.
const redirected = createGitHubRepository({ owner: 'Example', repo: 'Project', fetchImpl: async () => {
  const response = reply({}); Object.defineProperty(response, 'redirected', { value: true }); return response;
} });
await assert.rejects(() => redirected.resolveBranch('main'), error => error.code === 'REDIRECT_REFUSED');
const rejected = createGitHubRepository({ owner: 'Example', repo: 'Project', getAccessToken: async () => 'TEST_SESSION', fetchImpl: async () => reply({ errors: [{ type: 'UNPROCESSABLE', message: 'head changed' }] }) });
await assert.rejects(() => rejected.createCommit({ branch: 'topic/sf', expectedHeadOid: commit, changes: [{ ...reviewed, bytes }], message: { headline: 'Stale head' } }), error => error.code === 'COMMIT_REJECTED');
console.log(JSON.stringify({ status: 'pass', scope: 'GITHUB_TRANSPORT_CONTRACT', exactBinaryBlobVerification: true,
  incompleteAndUnsafeTreesRejected: true, sessionCallbackOnly: true, copiedReviewedChanges: true,
  expectedHeadSentToServer: true, rejectedCommitSurfaced: true, unknownMutationNeverRetried: true,
  realGitHubRead: 'NOT_RUN', authenticatedPrivateGit: 'NOT_RUN', actualCommitMutation: 'NOT_RUN' }, null, 2));
