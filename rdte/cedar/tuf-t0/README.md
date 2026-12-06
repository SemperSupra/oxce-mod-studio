# Cedar T0 — adopt reference TUF, not a custom publisher protocol

**Workcell status:** Original public, bounded RDT&E child of verified Cedar L1
PR111. Reuses the **actual previously verified** public mixed 8-profile Cabin
artifact15983649101 (provider ZIP exact SHA256
9a78392bf9e441774723db53eeef8b2dad07dc263fc263fd03af1b79b84526a7)
plus the unchanged M3 fork builder to generate two separately pinned,
immutable v1/v2 mixed browser/WASI/native Cabins and original source/license
notices. No new Cedar schema, resident CDRE module, distributed registry,
product source, production release, production keys or private inputs.

The producer test calls the **actual official python-tuf 7.0.1 reference
implementation** (tuf.api.metadata + ngclient Updater), not Cedar's earlier
S1/S2 experimental Ed25519 envelope. A localhost HTTP origin serves real
TUF Root, Targets, Snapshot and Timestamp role files; a separate trusted
Root bootstrap is given to the client out of band. Root has a 2-of-2 threshold;
other roles have separate signer keys. Consistent-snapshot metadata is
versioned, targets use hash-prefixed names and are verified at download.
All keys are disposable, process-memory-only and are NEVER logged, written
to the ZIP or deployed. Public root metadata and hash/length receipts may
be retained. CI records actual python/pip dependency versions.

The signed stable-channel target is a small independently TUF-verified JSON
file containing Cedar immutable product release and Blueprint digest. It does
not embed active executable code or supply host execution authority. After
TUF validates target integrity and role trust, a separate original Cedar
acceptance stage rehashes the exact original Blueprint and **all 11 artifact
files** (browser shim, WASIp2, four Go executables, WIT, notices) and checks
the producer's release identity; a validly signed but wrong Cedar pin fails.

Actual tests via Updater against localhost:
- Embedded/out-of-band root trust and threshold2, with a missing signature
  independently verified as below threshold.
- Signed v1 downloads the real target from a consistent-snapshot role chain.
- Signed v2 update and separately signed v3 return to v1, while metadata
  versions strictly increase. Older timestamp metadata cannot be replayed.
- Corrupt target bytes, tampered signed snapshot, and unauthorized Targets
  signer (even when legitimate Snapshot/Timestamp sign the new incorrect
  metadata hash) all fail closed.
- Explicitly signed but expired Timestamp and TUF signed target containing a
  false Cedar Blueprint pin are rejected.
- Valid Root key rotation is independently verified by both old and new
  2-of-2 thresholds; a missing old root key signature is refused.

**Boundaries**: Root and all role keys are generated in one disposable test
process and are not an independently provisioned operator trust root. No
offline HSM/threshold custody, production root/expiry policy or secure clock.
No signed public hosting, durable cross-device anti-replay, multiwriter
transaction, Service Worker app upgrade, native installer, human approval,
product save-data migration, physical Android/iOS, GPU, SLSA build attestation
or full OXCE/Signal Frontier game acceptance. Reference Python implementation
runs as external CI tooling and is NOT shipped as a required browser CDRE
runtime; separately qualified browser S2 remains an independent research shim
until a real production browser TUF adaptor earns its keep. No production
release or protected merge.

**Follow-on:** key-policy owner approval, pinned supply-chain lock/hash
verification of full TUF toolchain, real TUF trust-root distribution, stronger
consistency and delegation DOE, signed channel provider adapters, WASI/native/
browser runtime compatibility, active game/offline sessions, and legal/source
retention GC integration. This is an adoption/qualification workcell, not a
claim that TUF is already integrated into shipping Cedar.
