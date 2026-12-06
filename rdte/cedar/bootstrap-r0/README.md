# Cedar browser bootstrap R0: one logical Cabin, three admitted shim profiles

This is a bounded **browser-only** bootstrap producer and runtime exercise,
independent of product OXCE, EvoForge and WASI/Component Model shims. It uses
the existing Cedar Blueprint schema, core.mjs resolver, exact SHA256
content-addressed store and verified materialization. A build creates a
single Cabin with unprivileged desktop/touch leaf shims and a read-only
diagnostic overlay. The immutable Blueprint is pinned separately in an
already-executable browser ESM entrypoint. No dynamic dependency graph or
new resolver schema. Shims must have zero imports so that Blob import executes
exactly verified bytes without a second URL-fetch TOCTOU.

The browser entrypoint determines environment signal (touch, core WASM,
service worker availability) and selects one of two admitted runnable shim
profiles. Host-observed features do not grant rights or authenticate a
publisher. A requested profile is allowed only if both capability and
separate admission match. Diagnostics require explicit test-only
permission and cannot control browser/native processes or persist telemetry.
The loader requires CSP with script-src allowing self and blob modules; it
has no solution for an application that forbids blob executable imports.
Such a target must use an independently qualified pre-verified module/worker
loading mechanism.

The public CI matrix runs real Chrome/Chromium, Firefox and WebKit engines
on Ubuntu, plus macOS WebKit and Windows branded Edge where available.
Phone portrait/landscape/tablet are viewport/touch **emulations** in each
engine, not physical Android Chrome or iOS Safari. Tests check actual host
observations, selection, correct module identity, canonical store restore,
wrong publisher pin, unadmitted diagnostics, mismatched capability,
tampered shim body, explicit RDT&E observation and resource disposal.
No artificial successful GPU, WASI launch, native executable bootstrap,
security privilege elevation, game/save acceptance or full cross-device PWA
update/lifecycle qualification. No production rollout or main merge.

Future cross-target bootstrap adapters: Windows/macOS/Linux minimal OS entry,
WASI Wasmtime host component entry, Jco browser adapter. All should use
the same independently pinned Blueprint/Cedar resolver and request only
host-compatible admitted leaf shims. Add signed trust discovery, CSP-compatible
module loading, active session pins, real browser storage/worker and
actual game/UI/CLI/agent regressions before release.
