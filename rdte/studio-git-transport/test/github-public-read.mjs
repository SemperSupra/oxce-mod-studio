// Explicit opt-in real read: no mutation or credential is needed for this public source.
import assert from 'node:assert/strict';
import { createGitHubRepository } from '../src/github.mjs';
import { sha256 } from '../src/index.mjs';
const repository = createGitHubRepository({ owner: 'SemperSupra', repo: 'oxce-mod-studio' });
const commit = 'af3f9ec846c5745f756ae6041ba5977e4116411d';
const root = 'rdte/portfolio-snapshot/signal-frontier';
const sourcePath = root + '/user/mods/signal-frontier/Ruleset/10-core.rul';
const snapshot = await repository.readSnapshot({ commit, roots: [sourcePath, root + '/modstudio.project.json'] });
assert.equal(snapshot.files.length, 2);
const source = snapshot.files.find(file => file.path === sourcePath);
assert.equal(await sha256(source.bytes), '007f9525998523d0cc12b3a646a3b92a3480d16660a840b7a4a4cf2851c4101a');
const descriptor = JSON.parse(new TextDecoder().decode(snapshot.files.find(file => file.path.endsWith('modstudio.project.json')).bytes));
assert.equal(descriptor.id, 'signal-frontier');
console.log(JSON.stringify({ status: 'pass', scope: 'REAL_GITHUB_PUBLIC_GIT_OBJECT_READ', repository: snapshot.repository,
  commit: snapshot.commit, gitTreeSha1: snapshot.gitTreeSha1,
  files: await Promise.all(snapshot.files.map(async file => ({ path: file.path, size: file.bytes.length, baseBlobSha1: file.baseBlobSha1, sha256: await sha256(file.bytes) }))),
  authenticatedPrivateGit: 'NOT_RUN', actualCommitMutation: 'NOT_RUN', browserCors: 'NOT_RUN' }, null, 2));
