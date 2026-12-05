# Progressive delivery experiments

This isolated workcell tests acquisition and recovery around the existing browser-local OXCE workshop. It preserves the host's source/build/engine digest checks, ordinary native saves, diagnostic opt-in and incomplete mission gate. It does not interpret game rules or change engine semantics.

## Run the bounded acquisition controls

Use Node 22 or newer:

```sh
node --test rdte/progressive-delivery/delivery.test.mjs
CHROME=/path/to/chrome node rdte/progressive-delivery/browser.mjs
```

The controls use real HTTP, CacheStorage, WebCrypto and a minimal valid WASM module. They verify explicit qualified backend choice, complete closure, separate declared transfer/resident-object budgets, bounded parallelism (1–8 workers), cancellation, corrupt-cache refusal and recovery. Feature probes only identify prerequisites; shared-memory detection does not qualify threaded OXCE. Declared payload/resident-object budgets are not browser RSS or total wire-byte measurements.

## R1 retained actual stock comparison

Commit `6af0d2d791d979ecbbd77ab8140bd562ff06bd25` preserves the original eager/progressive stock experiment, including its exact source, workflow and raw evidence references in PR48. `real-workshop.py` is the historical comparison driver. Reproduce that baseline from its historical commit; current overlay/source pins belong to R2.

## R2 current host, separate engine selection and recovery

`inputs.json` freezes the public host/game/platform commits and independently verified stock/ModLab artifact and manifest digests. `assemble-current.py` invokes the existing host helper and packager with those measured engine descriptors. Corresponding-source downloads and their digest checks remain in the assembled site. No engine compilation or game-source substitution occurs in this workcell.

`overlay.mjs` changes only a disposable copy of that host: it defers generated game data until preparation, replaces eager precaching with `shell-worker.js`, and labels a controlled shell as a cached launcher rather than a complete offline game. The boot closure includes all source-verification inputs. Selecting a runtime still verifies its complete content/resources and executable before exposing Start. No in-game lazy-resource assumption is made.

The worker keys caches by registration scope and release identity. It checks actual metadata custody on each request, recovers a missing/corrupt index only from the same digest-bound release, and admits complete verified objects atomically. Network and cache response reads have explicit per-object bounds. Failed transfers do not admit partial objects. A failed sibling installation cannot delete another scope's cache. The experiment neither calls `skipWaiting` nor purges old release caches; eviction policy, quota management and automatic updates remain separate work.

The public-only workflow `progressive-workshop-r1.yml` now runs three complementary browser checks:

- `worker-lifecycle.py`: actual Chromium/HTTP/CacheStorage RED controls against the original R1 worker, followed by corrected metadata eviction/restart, wrong-release/tamper rejection, interrupted/corrupt/oversize transport, full-cache recovery and sibling isolation. Its tiny WASM fixture is separate from product execution.
- `real-recovery.py`: cuts an actual required stock WASM transfer after 65,536 origin-written bytes; requires visible refusal and no partial cache admission; restores the origin, verifies the complete cached binary, renders the actual stock menu and reopens a fresh page with the origin denied and browser offline.
- `dual-workshop.mjs`: observes zero engine or exclusively staged-content requests during boot; acquires only stock on first selection; refuses unprepared ModLab during an origin outage while stock remains usable; acquires ModLab independently; preserves one native campaign across real stock/ModLab debug and validation; reopens both cached engines with origin denial and browser offline.

Receipts preserve exact inputs, request/byte records, native saves, correlated ModLab traces, screenshots, audio captures, console warnings and first failures. The dual-runtime oracle is adapted from public PR53 commit `f7475dec8099930683d112dc5815f811d09b8f24`; cache scope isolation adopts the independently demonstrated PR52 invariant. Review the terminal exact-head workflow evidence before claiming a pass.

All transfer measurements are one localhost, uncompressed HTTP setup. They do not establish WAN/mobile performance, browser peak memory, complete tactical gameplay, human/perceptual audio acceptance, assistive-technology usability or a production updater. RDT&E remains separate from release qualification and deployment.
