# Mod Studio browser host

This target builds MIT Code OSS from the pinned upstream source and bundles the
same verified Studio extension used in native/web qualification. RedHat YAML is
the pinned MIT release package. It does not redistribute the Microsoft VS Code
web test build or GitHub Repositories extension.

See [INSTALLATION.md](INSTALLATION.md) for native VSIX installation, browser use,
qualified package hashes, and the distinction between source and engine evidence.
On first use the host creates its named Code OSS profile with telemetry explicitly
off. Subsequent launches preserve the existing profile and its user preferences.

The main static tree is `site/`; place its `studio/` directory alongside the PWA.
After the PWA imports a working copy, open `/studio/?project=<projectId>`, optionally
with `&file=<repository-relative-file>`. Both use the default
`oxce-studio-working-copies-v1` IndexedDB database. The extension mounts
`oxce-source://<projectId>/` directly. Saving changes the same source record seen
by the PWA and invalidates any runtime build bound to the earlier source hash.
The editor does not generate or overlay engine content.

Deploy `webview/` on a separate HTTPS wildcard static origin. Set
`site/studio/host-config.json` to
`{"webviewEndpoint":"https://{{uuid}}.your-isolated-webview-host/"}`.
The runtime files there are exactly `index.html`, `fake.html`, and
`service-worker.js`, plus their MIT license and third-party notices. The upstream
preframe validates the generated hash subdomain. A fixed subdomain cannot replace
that requirement without a separately reviewed Code OSS adaptation.

This host provides a persistent browser working copy. It does not claim Git
clone/fetch/commit/push or authenticated access to a canonical private repository.
No GitHub token is shipped. Native VS Code can use its existing Git provider;
Microsoft-hosted vscode.dev can use its licensed GitHub Repositories provider.
An authenticated self-hosted Git adapter is a separate integration requirement.
