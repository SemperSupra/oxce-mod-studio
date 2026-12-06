# Cedar WASI/Component Model R0

Bounded original-public source integration workcell H in canonical Cedar DLE #27.
No runtime replacement, product release, new schema or separate registry.
The existing resolver, final inventory, SHA256 object store, verifier and
local materializer package both a real Rust WASI Preview2 command component and
a typed-WIT JavaScript Component Model binary.

Pinned external release archives in CI:
Wasmtime 48.0.11 SHA256 662d75719d9619feb70f4b365592c195dc9f62adf9707d4c7f10b0feac938192
wasm-tools 1.264.0 SHA256 cd8f0476b2cf39b5ea938b1617cfd26b288323049ba623db111b49da718fd4a1
Jco 1.43.0 and componentize-js 0.25.0 exact direct dependencies.
Rust compiler/target identity is recorded; transitive npm lock/provenance
still requires separate qualification.

Native WASI job: actual rustc wasm32-wasip2 compilation; independent wasm-tools
component validation and WIT extraction; Wasmtime actual execution; negative
filesystem and environment capability denial, explicit grants, source/byte
corruption, stale Blueprint pin and incorrect profile refusal. Distinct from
a production Wasmtime service or signed publisher policy.

Typed Component Model job: original cedar:math@0.1.0 WIT; JS implementation
compiled to a component by componentize-js, independently validated/inspected,
invoked by Wasmtime, transpiled to actual JS/WASM through Jco and executed by
Node/Chromium. Native JS control and WASM must match u32 rollover/string cases.
Generated browser files must be present in restored Cedar artifact closure.
Browser WASI host shims beyond this pure component are NOT qualified.

Follow-on test matrix: WASI missing imports, wrong WIT versions, incompatible
runtime/host version, malformed binary, corrupt/truncated/redirected resources,
resource limits/traps/fuel, byte and performance differences across languages,
async streams/Preview3, actual browser CSP, offline asset recovery, active
component instances, multi-release update/rollback, artifact retention and GC.
No engine/GPU/gameplay or private credentials projected into public workcells.
