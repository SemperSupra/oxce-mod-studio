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
