# Cedar WASI R2 — deterministic boundary, corruption and reproducibility DOE

Child of exact signed-WIT R1 terminal PASS; do not edit or reinterpret failed
original unsigned u32 v0.1 WIT source. Rebuild the original signed-s32 v0.2
component with pinned componentize-js, Jco and Wasmtime versions. Compare the
component bytes with R1 exact digest; drift is an independent reproducibility
failure until explained. Execute 521 fixed+seeded native/Jco boundary inputs,
42 independent Wasmtime invocations, and 512 actual Chromium typed WASM calls
against an ordinary unsigned JS reference; include long/Unicode/NUL strings.
Keep first failing input and tested seed. Corrupt exactly one immutable component
object, reject the requested materialization, leave no partial destination,
restore the exact object, then re-materialize and rehash. No new runtime module,
permanent cache, signed publisher trust, wasm component update or product release.

This is property-based deterministic sampling, not a proof over all u32 or
WASI worlds; ABI acceptability is specific to s32 v0.2 with explicit caller
conversion. Later priorities: multiple compilers, consumer-owned data schemas,
import/resource/async/trap/timeout quotas, browser offline/CSP/multiple sessions,
WASI 0.3 interface compatibility and actual integration into OXCE/EvoForge.
