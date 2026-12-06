# Cedar R4 — scoped content-addressed browser acquisition

This builds upon the exact R2 worker already verified with the stock and ModLab
real game. It composes a **new disposable experimental worker**, generated only
after the unchanged host assembly and Cedar OXCE Blueprint projection are
verified. Production worker sources, engines, game source, saves and deployed
origins remain unchanged.

Build-only install-digest.mjs pins the known worker blob, verifies the full
indexed assembly, maps each known static path to its declared MIME type under
the exact current test-origin contract, rehashes the manifest/release, and
rewrites only the unindexed sw.js and precache.json. It does not modify
the existing Cedar product Blueprint/profile/admission policy. A new
scope+release-qualified CacheStorage name stores bodies by digest. Each client
response is reconstructed using its own URL's declared MIME type and
no-store/length metadata. The first network acquisition checks the strict
local server header envelope. Publisher MIME is canonical across HTTP origins (including YAML label variations); unknown security headers, object lengths, status and cache-policy drift still fail closed. This
experiment is NOT a generic server/CDN-header-preserving worker.

The independent real-game job exercises interrupted WASM recovery, fresh
stock, unavailable ModLab refusal while offline, cold/reopened stock, ModLab
debug, ModLab validation without save mutation and stock restoration offline.
Its existing product/source and trace oracles remain. The emitted receipt
compares actual local HTTP response-body bytes to the original qualified R1
ModLab workload and refuses a purported benefit if no measured improvement.

This is not a production updater, cross-scope cache, native package manager,
multi-tab activation/rollback or physical memory benchmark. No signed release
discovery. Treat any MIME/header incompatibility in another host as an
unqualified environment, not authorization to skip validation. Do not merge
into the production worker without separate compatibility/security review.

The first R4 CI run retained an original malformed generator failure and the
second reached the injected WASM interruption/retry but the older original
recovery oracle checked the now-invalid URL cache key. The test-only adapter
pins its exact source blob and changes only the cache lookup target to the
digest key. All original corruption, partial-transfer, offline, game and
trace assertions remain. Neither failure is erased from the history.
