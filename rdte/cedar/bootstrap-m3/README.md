# Cedar M3 — actual dual-release stage/refusal/rollback rehearsal

Nonproduction RDT&E child of separately qualified M2 PR97; no new
runtime resolver/schema or generic package manager. Exact provider-verified
public M2 artifact15983649101 SHA256
9a78392bf9e441774723db53eeef8b2dad07dc263fc263fd03af1b79b84526a7
is independently recovered. Release v1 is left unchanged. Only the original
unprivileged shims/desktop.mjs receives a harmless new comment in release v2;
the existing Cedar Blueprint artifact SHA/size, declared release and generated
browser entry pin are independently recomputed. WASIp2, all four Go native
executables, WIT, licenses/notices and other shims remain SHA-identical.
The experimental producer packages BOTH releases using existing Cedar
store.mjs into a shared content-addressed object store. The second release
may add only four small objects (changed shim, generated Blueprint, entry,
producer receipt) and must reuse at least 13 existing objects. Each release
is independently materialized to a separate disposable path with its exact
new hash and no overwrite.

Real Chromium/Firefox/WebKit each keep two v1 browser launcher pages open
while an intentionally corrupt v2 shim and then v2 Blueprint are refused.
Existing pages remain on v1; after fault repair a new page starts from v2
while both old pages retain v1. A deliberately unauthenticated TEST-ONLY
/stable HTTP redirect selects v1, then v2, then v1 again; each target's
browser entry itself still verifies its own exact pinned Blueprint/shim.
All affected pages explicitly dispose their shim. No successful result
may be claimed if older pages silently take on a changed release, if an
unverified v2 starts, if an object hash changes in v1, or if any browser
has a page error. Independent 3-engine reconciliation checks raw receipts.

This demonstrates controlled immutable staging and coexistence of different
application entrypoint revisions. It does NOT implement TUF/signed publisher
metadata, a secure production mutable channel, true browser service-worker
activation, a durable cross-tab/session lease or app data migration, native
process replacement, partial download, rollback over a one-way save migration,
GC safety across offline devices, resource shedding, or full OXCE gameplay.
Mutating a test /stable redirect alone grants no publisher authorization.
Keep permanent source trust and product-release acceptance outside the
disposable experiment. No secrets, private repos, paid CI, mainline merges
or production hosting.
