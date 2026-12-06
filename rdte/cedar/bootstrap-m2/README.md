# Cedar M2 — one exact release, three execution host families

Owner-directed independent RDT&E child of verified M1 PR95 and qualified N1
PR96. One **logical** Cedar Cabin (not a single universal binary) contains
browser desktop/touch/diagnostic shims, a Rust wasm32-wasip2 original CLI
component/WIT/source notice, and Go native executables for linux/amd64,
windows/amd64, darwin/amd64 and darwin/arm64 plus their source/license notice.

The build uses upstream M1 exact source producer/host entry, and the pinned
public N1 exact head ee273b1083838174879656139c4597a769fb292c via separate
read-only sparse checkout. Existing Cedar schema and core resolver are
unchanged. The M2 assembler independently validates exact M1 and N1 donor
Blueprint pins, their expected native/wasm artifact bytes and notices,
rebases ONLY the generated Blueprint and browser pin, then packages the
final complete tree using existing immutable CAS pack/materialize.

One ephemeral GHA Ubuntu producer builds all original components, produces
one exact Blueprint SHA256, tests complete store restoration, and uploads
one immutable *test artifact*. It exposes its independently checked pin and
release through read-only GHA job outputs. Three native consumers on actual
free-tier Ubuntu, Windows and Apple Silicon macOS runners download the SAME
artifact and verify the host-appropriate Go code: exact selected path, pin,
native artifact SHA, real compute, wrong profile/capability/pin and actual
corruption refusal; Linux additionally verifies Wasmtime48 P2 and CLI
denied-vs-explicit filesystem resource grant. A fourth browser job runs
actual Chromium, Firefox, WebKit and their emulated touch portrait/landscape/
tablet contexts using the existing qualified B0 browser oracles on the
same delivered release. Do not equate GHA job-output pin provenance with
signed publisher approval or a secure public release channel.

Do not reintroduce absolute host-specific metadata or CRLF into the release;
N1 donor's canonical text and original source SHA remain distinct. Native
executable mode lost by generic Cedar CAS is restored only in a verified
disposable host stage. Running native code has the ordinary OS permissions;
this is NOT a native process sandbox or a privileged diagnostic capability.

Still unqualified: production signed release metadata/TUF; root trust
provisioning; native installer and executable CDRE self-bootstrap; physical
iOS/Android; full OXCE/Signal Frontier game on all engines; browser WebGPU,
audio/PWA offline/multi-release transitions; general WIT cross-language
semantics, WASIp3 and arbitrary host rights; user data migration and garbage
collection; diagnostic host-control and live plugin/hot swap. Preserve
game/Studio and GPU/Agent Dispatch authorities, no protected merge/release.
