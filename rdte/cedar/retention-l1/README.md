# Cedar L1 — conservative install pins and recoverable CAS quarantine

Owner-directed RDT&E child of verified M3 PR100, separate from concurrent
CDRE audio, game/Studio QA and publication writer branches. Reuse exactly
original M2 candidate artifact15983649101 SHA256
9a78392bf9e441774723db53eeef8b2dad07dc263fc263fd03af1b79b84526a7,
then the unchanged M3 generator to create two immutable full-distribution
Blueprints and one shared Cedar content-addressed store: 17 original unique
digest objects plus 4 new objects for a harmless updated browser shim.

A new **host-owned** build/distribution-only retention registry contains
separate live channel root, rollback hold, installed-client pin, explicit
source/notice retention hold and unresolved offline-device flag. It DOES NOT
modify Cedar core resolver, existing store.mjs, product code or Blueprint
schema. A background timer, absent heartbeat, expired lease or stale browser
tab is NOT sufficient evidence to delete objects. All exact Blueprint
metadata are pinned by SHA256; each store object is verified before planning.
The host only acts with an explicit **CI fixture approval flag** and exact
retention generation/plan digest, not a production authorization token.

DOE:
- Start with 21 actual digest objects, 17 objects needed by current v2.
- Unknown offline clients block quarantine outright.
- Clearing unknown clients alone leaves v1 protected by rollback/install/notice.
- Removing rollback alone leaves installed client + notice roots.
- Removing installed device leaves notice retention root.
- Only a separate explicit release of the notice hold makes four v1-only
  digest objects eligible. Source/license objects shared with v2 remain
  pinned regardless of old release cancellation.
- No stale plan, unapproved root changes or corrupt CAS object may proceed.
- During first object move, crash before new pointer publication; restart
  a distinct Node process and restore all objects.
- After all four moves and pointer commit, crash before journal cleanup;
  new process confirms committed quarantine and leaves current 17 objects.
- NO permanent disk deletion. A quarantine directory retains the four old
  objects for reversible owner-controlled recovery.
- Re-materialize the exact v2 Cabin from the reduced live CAS and run
  unchanged Cedar browser bootstrap in actual Chromium, Firefox, WebKit
  across desktop and emulated mobile layouts; v1 cannot silently stage from
  missing live objects. Retained v1 artifact archive remains available
  separately in the original upstream public test receipt.

Strict limitations: this is not a trusted real-world offline client
inventory, not independent legal retention determination, not TUF or secure
release authority, and not a production GC decision. CI test owner flag is
not an authentication credential. Registry is **single writer** with an
exclusive lock for quarantine and process-interruption journaling; ordinary
owner root-change revisions are atomic rename only. Does not prove OS fsync
power-cut durability, distributed multiwriter fencing, permanent deletion,
native installation, actual saved game migrations, physical iOS/Android,
or an active game with network partitions. Implement those later only with
data/evidence and real product-controlled source obligations.
