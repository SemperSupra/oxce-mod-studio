# Cedar S1 — verified signed channel and interrupted activation RDT&E

Owner-authorized bounded child of terminal Cedar M3 PR100, not a production
updater. Reuse the exact qualified public M2 ZIP artifact15983649101 and
M3 existing fork to create two immutable, SHA256-pinned, unchanged v1/v2
Cabin releases with identical WASI/native executables and licenses. No new
Cedar Blueprint schema, runtime shims, product/game code or package registry.

Ephemeral original Ed25519 private signing key lives ONLY in GitHub Actions
test process memory; no private key file, PEM text or long-lived credential
is committed, uploaded, embedded or logged. A separate public SPKI SHA256
trust digest is independently passed to verification (cannot be obtained
from the unverified channel payload itself). Signed metadata includes exact
stable channel, strictly monotonic sequence, bounded issued/expiry times,
immutable release and Blueprint digest and an enumerated target.
Typed canonical JSON representation is stable and requires an exact field set.
The signatures are detached; tampered metadata/active-pointer references
and unauthorized signing keys fail closed. No mutable channel URL is itself
considered an authority.

The host controller validates original real Cabin bytes and complete
artifact/notice closure before writing a *test-only* staged journal. A
single-writer atomic rename updates the active signed envelope and can be
reconciled after deliberately injected interruption before or after pointer
replacement. An independently signed version-3 channel revision explicitly
rolls back to old retained version1 without lowering the security metadata
generation. A previous valid generation2 signature cannot force rollback.
The test-host /stable redirect only points to already verified signed
active channel state. Browser entries also retain their exact independent
M2/M3 Blueprint pin and verify shim bytes.

Real Chromium/Firefox/WebKit each keep two old clients alive, prove
release2 selection after recovering a crash, and separately signed rollback
to release1 for new clients; older pages retain their immutable release.
Tests also force wrong publisher root, wrong signer, altered signed target,
expired/future metadata, reused sequence, corrupted next-release file,
tampered persisted active pointer, and two distinct crash windows.
Independent terminal oracle requires all 17 negative/positive controls
per engine and exact release/pin parity. Real browser errors and raw HTTP
ledger and screenshots remain attached.

**NOT TUF:** no Root/Targets/Snapshot/Timestamp roles, delegations,
threshold signatures, key rotation/revocation, transparency or trusted time.
Fixture uses an intentionally frozen clock, one process holding publisher
key, single-writer local filesystem and simulated process exceptions;
not an OS power-failure fsync/transaction durability proof. No public
signed channel publication or actual signed network client trust
provisioning. Browser does not itself implement Ed25519 channel verification;
the trusted host controller makes channel decisions, and the browser has
its own statically pinned immutable release.

**Additional open lifecycle gates:** durable multi-tab/worker session leases
across browser termination, Service Worker activation/version rollback,
actual application save-data migration and old-code/new-data safety, real
user/offline device retention and GC, native installers, production TUF/SLSA
integration, secure channel/clock/key custody, eventual source/mission
acceptance, and physical mobile/GPU qualification. These are separate
workcells. No product merge, private CI or unauthorized launch.
