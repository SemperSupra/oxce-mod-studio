# Cedar S2 — Real browser-side signed channel verification

Isolated owner-directed workcell child of successful S1 experimental
Ed25519 release journal, on exact original M3 v1/v2 Cabins. Extends evidence
that the *browser itself*, not merely the test HTTP controller, verifies
a full signed channel envelope using WebCrypto Ed25519 against a separately
supplied, pinned SPKI SHA256 trust-root fingerprint. The test only uses an
ephemeral Ed25519 key in Node process memory; publisher private key never
appears in any served JS/HTML, file, log, archive or deployment.

A build/test-only trusted gate ESM embeds the independently supplied public
SPKI key, SHA256 and separately reviewed release-entry SHA256 allowlist.
The browser fetches full canonical signed channel JSON and verifies:
valid Ed25519 signature, fixed schema/version, bounded issue/expiry, increasing
channel generation, no divergent metadata at the same sequence, release
Blueprint exact SHA256 and identity, publisher-prepinned target entry bytes,
and exact embedded release pin. Browser only then navigates into the selected
Cabin. The existing B0 entry separately revalidates the Blueprint and exact
shim bytes, so a signed redirect alone never admits a changed shim.

Qualify on real free-tier Playwright Chromium, Firefox and WebKit:
signed v1 with two older active clients, unauthorized second issuer,
changed signed target, expired/future metadata, correctly signed wrong
Blueprint digest, corrupted entry, invalid JSON, signed v2 promotion,
older but still valid signature replay denied by local generation record,
new signed v3 rollback to v1 without changing active v2 client,
different signed release under same generation rejected, all active leaves
disposed and no page errors. The test root is independently *embedded* but
generated in the same CI actor, so this is not authenticated source of trust
for production; trust bootstrapping/key rotation remain separate.

Significant limitations: not TUF Root/Targets/Snapshot/Timestamp,
not trusted clock, not a protected per-client monotonic counter, not native
process security, not independent code signing for the trusted gate itself,
and not secure origin storage against XSS or local user attack.
localStorage is used as a test-only cross-tab persisted sequence receipt and
cannot prove durable offline installs or cross-device replay defense. No
Service Worker update transaction, network CDN signed storage, production
rollback channel, native installer, game save migration or GC admission.
Actual Firefox/WebKit Ed25519 support must be observed; if unavailable,
fail closed and record unsupported as an uncovered compatibility gap.
