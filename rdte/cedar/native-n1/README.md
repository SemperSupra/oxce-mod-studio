# Cedar N1 — Go native executable profile matrix

Independent owner-authorized free-tier RDT&E sibling of Cedar M1 and B0.
One logical native Cabin contains four Go target binaries: Linux amd64,
Windows amd64, macOS amd64/arm64. The existing Cedar Blueprint schema,
finite-profile resolver, SHA256 content-addressed store and verified
materializer remain unchanged. The Node host-compatible entry selects only
the exact profile matching actual OS and architecture, checks the independently
supplied full Blueprint pin and verifies the selected native binary and license
before execution.

The temporary executable staging step is deliberate: the current Cedar CAS
does NOT preserve POSIX executable file modes (it stores objects as generic
bytes with mode 0644). Do not alter hash verification or incorrectly mark this
as a complete native installer. The host copies exact verified bytes into a
private disposable executable path, applies 0700 on Unix, checks bytes again,
executes the original Go code WITHOUT a shell and removes the stage. Native
processes are NOT sandboxed here: host OS policies and explicit owner deployment
admission must control filesystem/process/network rights. For this fixture the
launcher strips ambient environment variables and allows only an explicit
test variable if granted, but that is not a security sandbox. No privileged
debug/admin rights or hidden background work.

Public GHA runners: Ubuntu 24.04, Windows 2025, macOS 15 with pinned Go toolchain
and native Node bootstrap. Each runner cross-compiles all four targets using
the same recipe and records the complete digest inventory/release pin, stages
and re-materializes the Cabin and runs the selected exact target as a real
process. Negative tests: wrong publisher pin, missing host capability, wrong
platform, cross-job profile, tampered binary, denied-vs-explicit environment,
stage cleanup. Cross-run reproducibility comparing three actual independent
host builds is a separate evidence check; identical version flags do not
establish identical bytes until digests are compared.

This proves reuse of the Cedar contract for real native output, NOT a standalone
native CDRE executable bootstrap, native package installation/upgrades, OS-level
sandboxing, Windows/macOS signed publisher trust, arbitrary plugin ABI, or
automatic deployment. An eventual native Go bootstrap may embed/reuse a
translated Cedar core only after actual compatibility/maintenance evidence.
Next integration should combine this approved native profile with M1 browser+
WASI artifacts into one multi-target signed publication, not duplicate a
second registry.


## First independent OS run and root cause

The first GHA 3/3 OS run compiled all four binary profiles to **identical**
per-target SHA256 values and all three host execution/refusal jobs passed.
However its complete generated Cabin release differed on Windows vs
Linux/macOS. Source Git checkout on Windows converted LF to CRLF, and
the producer included host-specific Go-version text/raw source identity
in the packaged producer.json; this is **not** executable byte drift.

Corrective treatment: use explicit LF canonicalization solely for immutable
text source evidence and the distributed license notice. Record the actual
raw source and full host toolchain version in the **separate CI evidence**
console receipt, never mislabel a raw-source digest as the same across hosts.
Keep identical native binary bytes unchanged, construct host-neutral
producer.json and release identity, then require independent 3-OS
same-byte producer/Blueprint/release equality via reconcile-matrix job.
If equality fails, retain raw identities and forbid promotion. This makes
the cross-host result a hard gate, not a narrated comparison.

The existing generic Cedar CAS still does not preserve POSIX executable mode;
the native host-adapter sets 0700 only on an independently verified, temporary
executable copy and destroys it after running. Native process remains
OS-authority privileged and is NOT sandboxed by Cedar; env stripping is
only tested process configuration, not security isolation.
