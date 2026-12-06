# Cedar WASI R1: cross-host u32 boundary corrective DOE

R0 actual unsigned u32 typed WIT component fails exact 32-bit unsigned
boundary semantics in BOTH Wasmtime 48 and Jco 1.43 Node. Ordinary JS oracle
gives correct 0xffffffff, guest component gives 0xffe00000. Input 0x80000000
comes back 0. Rust WASIp2 CLI and basic strings/browser tests PASS. Preserve
R0 head, raw 11-case host differential, and first failures.

R1 proposes a distinct signed WIT package cedar:math@0.2.0 using explicit
s32 input/output and caller-side unsigned mapping. No silent version/
interface substitution. The same actual negative value set must match the
ordinary JS modulo 2^32 reference through Wasmtime, Jco/Node and Chromium.
Existing Cedar profile resolver must refuse a 0.1.0 profile. New source is
original and public. Test-only producer uses componentize-js and existing
Cedar store and WIT/artifact verification. Real Wasmtime/jco WASM never
bypasses signature/admission or host restrictions. A positive signed test does
not repair or qualify the unsigned ABI in v0.1.0; consumers must explicitly
choose the signed v0.2 interface with its own acceptance evidence.

Follow-on: source of unsigned loss in componentize-js canonical lifting,
other compiler implementations (Rust/TinyGo), browser/network/streams/async,
large strings/arrays and fuzzing at numeric boundaries, and CPU/memory DOE.
