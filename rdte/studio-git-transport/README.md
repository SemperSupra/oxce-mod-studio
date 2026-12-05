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

Primary protocol references:

- [GitHub Git trees](https://docs.github.com/en/rest/git/trees)
- [GitHub Git blobs](https://docs.github.com/en/rest/git/blobs)
- [CreateCommitOnBranchInput](https://docs.github.com/en/graphql/reference/commits#createcommitonbranchinput)
- [FileChanges](https://docs.github.com/en/graphql/reference/git#filechanges)
