# Cedar T1 — independent TUF publisher and consumer jobs

This is bounded, owner-directed public RDT&E, not a shipping updater.
Real original M2 eight-profile browser/native/WASIp2 Cabin and M3 derived
second immutable release are imported from exact public artifact15983649101
SHA256 9a78392bf9e441774723db53eeef8b2dad07dc263fc263fd03af1b79b84526a7.

**Trust and publisher isolation:** A *single* Ubuntu public GHA issuer job
uses existing original T0 OriginalTUFRepository and official python-tuf
7.0.1 to generate 2-of-2 Root, separate Targets/Snapshot/Timestamp roles,
consistent-snapshot metadata and signed hash-prefixed stable target files for
three metadata generations: v1 -> v2 -> v1. Root rotation is signed by BOTH
old and replacement 2-of-2 thresholds. All five signing keys (including
replacement roots) live only in publisher Python process memory. NO private
key, account token, secret or private source is uploaded. The public artifact
contains only authenticated TUF repository role bytes, separately exported
PUBLIC Root bytes, signed target files, the two full original Cabins and
source/license notices. The Root SHA256 leaves the issuer via a normal
GitHub job output, not via a mutable target or a client self-selected key.
Do not mistake this same-workflow output for independent operator bootstrap.

**Client isolation:** Three independent hosted consumer jobs (Ubuntu24,
Windows2025, macOS15 Apple Silicon) each download the same issuer artifact,
verify the publisher Root file against the separately passed pinned SHA256
and pass that Root as bootstrap to real official tuf.ngclient.Updater.
Each job uses fresh Python 3.12 and pinned exact direct python-tuf and
securesystemslib dependencies with local HTTP server serving frozen,
published role bytes and target files; client has NO signing imports/keys.
Each transition uses a new Updater instance on the SAME persisted trusted
metadata cache (single writer). The client authenticates v1, v2 and the
newer signed v3 rollback-to-v1; it independently rehashes the exact matching
Cedar Blueprint, all 11 original artifacts/notice and original producer
identity after verifying a TUF-signed target. Negative tests reject stale
timestamp replay, damaged signed target content, Snapshot/Timestamp
mix-match, altered Timestamp, incomplete old Root threshold rotation
and intentionally incorrect trusted-root pin. All actual HTTP target and
versioned metadata requests are recorded. A fourth, independent Ubuntu
gate downloads *all three* consumer receipts and the issuer's public receipt,
and requires exact same Root pin, original Cedar release identities and
all named positive/negative controls across distinct host OSes.

**No new Cedar manifest schema/runtime, no second crypto implementation, no
TUF Python package in the CDRE browser shim.** This is external packaging/
client-qualification tooling. Repo role and package sources are original/
official and test host data are public; no production artifact promotion.

**Not proven**: root out-of-band provisioning by an independent real-world
owner, offline threshold key custody, HSM, secure clock, CDN publication,
multi-writer or power-cut durability, client-side TUF in an installed SPA,
real remote device offline install leases, persistent browser service-worker
hot update, native installer, game/user data migration, actual Signal Frontier
gameplay/audio or physical iOS/Android. Future acceptance requires secure
publisher/root provisioning, independently authorized release promotions,
signed distribution to real hosts, session/asset retention, and actual product
regressions. Maintain DLE receipts and previous T0/L1/S1/S2 holds.
