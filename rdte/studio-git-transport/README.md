# Studio GitHub repository transport

This reviewed public extraction carries ordinary Git bytes for the shared Studio
working copy. It does not interpret OXCE rules or generate a runtime game.

`src/github.mjs` exports `createGitHubRepository({owner, repo, getAccessToken})`.
The host supplies an ephemeral session callback for authenticated operations;
public reads work without one. Credentials are never stored, logged or returned.
The only network destination is the GitHub API, with redirects and browser
cookies disabled.

- `resolveBranch(branch)` returns the actual exact commit behind a named branch.
- `readSnapshot({commit, roots})` returns immutable revision identity and original
  bytes, verifying every selected Git blob. Paths remain relative to the real
  repository root. Truncated trees, symlinks, submodules, collisions and oversized
  source are refused.
- `createCommit({branch, expectedHeadOid, changes, message})` copies a reviewed
  change set and sends GitHub's atomic expected-head precondition. Changed files
  require their SHA-256. A lost mutation response has an unknown outcome and is
  never automatically retried. The operation does not overwrite or reset the
  browser working copy after committing.

The host must provide real sign-in and deliberate local-baseline reconciliation.
This extraction supplies neither an OAuth client secret nor a proprietary GitHub
Repositories extension. It is not a full clone, merge, executable-mode, Git LFS,
submodule or Git UI implementation.

`test/github-transport.mjs` qualifies failure boundaries with an explicit contract
fixture. `test/github-public-read.mjs` reads two real public Signal Frontier files
at commit `af3f9ec846c5745f756ae6041ba5977e4116411d` using the Git object API.
`test/browser-read.cjs` separately exercises the same real read and CORS in
Chromium. Neither public read proves authenticated canonical private Git or a
real commit mutation. The Studio VSIX is unchanged by this independent module.

## Clean published snapshot updates

`src/index.mjs` also exports `adoptCleanRepositorySnapshot({store, projectId,
repository, commit, files, origin, expectedCommit, expectedGeneration})`, returning
the same working-copy API as `openRepository`. Incoming bytes, optional Git blob
hashes and paths are validated before the atomic source transaction. The exact
prior repository, commit and generation must still match in that transaction.
Advancing to another commit is refused if any local edit or deletion exists.
Saves are untouched. A new exact commit starts generation zero: generation is
local to a commit, and callers must compare commit, generation and tree hash.

Same-commit adoption is a no-op which verifies the supplied publication against
the stored baseline and preserves generation, edits and deletions. Different
bytes claimed at the same commit are refused. `test/adoption-cases.mjs` exercises
these boundaries with real IndexedDB and separate connections, including an edit
while adoption preparation is paused and two competing adopters. Its tiny source
and revision strings are explicitly storage controls, not Git or engine proof.

Primary protocol references:

- [GitHub Git trees](https://docs.github.com/en/rest/git/trees)
- [GitHub Git blobs](https://docs.github.com/en/rest/git/blobs)
- [CreateCommitOnBranchInput](https://docs.github.com/en/graphql/reference/commits#createcommitonbranchinput)
- [FileChanges](https://docs.github.com/en/graphql/reference/git#filechanges)
