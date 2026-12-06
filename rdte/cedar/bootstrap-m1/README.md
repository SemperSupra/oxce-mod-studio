# Cedar M1 — One logical browser + WASI Cabin

New, disjoint owner-directed RDT&E child of verified Cedar B0 PR91.
One existing Cedar Blueprint schema includes the exact three B0 browser
shim leaves (desktop/touch/read-only diagnostic) and original independently
compiled Rust WASI Preview2 command, extracted WIT, corresponding source license.
The producer rehashes/repins the shared Blueprint and browser entrypoint;
the host-native Node CLI receives the same exact pin through an independent
test authority and refuses missing/replaced objects before running the native
Wasmtime 48 runtime. No independent component registry, new runtime ABI or
alternate resolver schema.

Important: the minimal Node host launcher is an externally admitted host
entrypoint, not a self-executing WASI module. Its job is to observe exact
Wasmtime host version/capabilities, apply existing Cedar finite-profile
resolution and byte verification, independently validate the WIT/component,
then delegate runtime operation to Wasmtime. The Rust component is the WASI
application payload; it is not misrepresented as a CDRE runtime shim.
Browser ESM is the other minimal host entrypoint, selecting only browser
profiles. Neither may select the other's application job. Both receive
the same Blueprint digest, not a mutable "latest" link.

Original Rust WASI source and LICENSE copied from qualified public R0
PR86; compiler 1.90.0 wasm32-wasip2 and upstream Wasmtime48.0.11 /
wasm-tools1.264.0 official tarballs pinned to SHA256 in CI. The browser
shim tree is byte-for-byte unchanged from parent PR91; only the generated
release Blueprint/entry pin are updated. The whole mixed Cabin is packaged
and materialized through the existing Cedar distribution store.mjs.
No permanent deployed service, private inputs or new GitHub repo.

Actual GHA test conditions: wasm-tools validation/WIT extraction, complete
selected closure and release identity, WASI computation; filesystem/env
denied without host preopens and admitted only with independent host grants;
unadmitted browser/wasi cross-selection, missing host capability, wrong
Blueprint digest, corrupted WASI binary/WIT; Chromium/Firefox/WebKit actual
browser contexts desktop/touch/mobile-emulated, diagnostic read-only opt-in,
corrupt JS shim refusal, release/capability negatives, and disposal.
No Windows/macOS native launch, physical Android/iOS, signed publisher
metadata, production CDN, multi-release update, WASI3, component WIT
interoperability or actual OXCE game acceptance is claimed. Diagnostic
test toggle is not production authorization.

Next workcells should include: actual native/Go host entry, WASI launcher
integration and lifecycle resource budgets, signed release metadata, loaded
diagnostic overlay + restore, browser blob-denied CSP alternative,
full browser game PWA cross-engine acceptance and real device sensors.
