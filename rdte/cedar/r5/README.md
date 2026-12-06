# Cedar R5 — actual browser lifecycle/custody controls

This independent workcell reuses the already qualified R4 actual stock/ModLab
compiled Cabin. It does NOT generate synthetic product artifacts, change the
runtime worker, alter the engine/game, or publish a release. Actual Chromium
loads the exact R4 scope/release-keyed digest worker and its real 66 boot files.

Controls: second concurrent tab in one scope, deliberately failed sibling-scope
service-worker install on the same origin, forced ServiceWorker stop/restart,
evicted internal manifest online/offline repair, corrupt cached content fail
closed and online re-download, two-tab offline reload with zero origin requests.
Report raw bounded HTTP ledger and first failure per stage. Workload deliberately
does not start two concurrent game engines or mutate player saves; R4 already
qualified actual single-journey stock/ModLab native save behavior.

Do not infer production update, quota-exhaustion recovery, multiple live game
sessions, hardware residency, memory shedding, plugin swapping, signed release,
cross-origin auth, or remote provider compatibility from this experiment.
Release/scope isolation remains a hard gate, not permission to share caches.
