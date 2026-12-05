# Cedar: two-consumer delivery contract

Within Cedar, CDRE is the lightweight runtime shim that resolves a requested
job and observed host capabilities to an exact, explicitly admitted
component/artifact configuration. This bounded experiment
connects that common contract to existing OXCE and EvoForge implementations.
It adds no general dependency solver, engine, package registry or save store.

## Vocabulary: Cedar, CDRE, Cabin and Blueprint

- **Cedar** is the overarching architecture and ecosystem for build integration,
  composition, distribution, deployment and lifecycle management. Existing
  producers and tools are composed rather than replaced.
- **CDRE** is Cedar's lightweight runtime shim. It consumes an admitted Blueprint
  and profile, resolves composition against observed host capabilities, and
  coordinates verified acquisition, materialization and runtime lifecycle with
  the existing host. Build-time producer adapters belong to the Cedar ecosystem;
  they are not CDRE by definition.
- A **Cabin** is a named deployable application or capability composition managed
  by Cedar for an admitted runtime target. A Cabin may combine existing software
  components, features and artifacts. A Cabin release/profile is not the same
  thing as an active runtime instance; selection alone does not establish
  deployment or qualification.
- A **Blueprint** is the declarative manifest describing a Cabin's components,
  dependencies, artifacts and profiles. The existing Cedar manifest is the
  Blueprint representation in this experiment, not a second schema. Host
  capability observations, trust/admission policy and mutable user data remain
  separate.

Use these terms in documentation and human, automation and agent-facing
descriptions. For example, an OXCE Cabin or ModLab Cabin can use the existing
stock play or diagnostic profile respectively. A named Cabin does not imply
a new repository or a deployed/accepted product. EvoForge currently qualifies
build metadata projection, not a deployed Cedar runtime.

This naming convention introduces no API, JSON-field, file, digest or protocol
rename. Other cedar-inspired names are provisional until an actual distinct
capability needs them.

## Current implementation

| File | Responsibility |
| --- | --- |
| `core.mjs` | Pure finite-profile selection, dependency closure and exact artifact bindings |
| `adapters/oxce-producer.mjs` | Cedar build-side Blueprint projection from verified workshop metadata; not shipped to CDRE |
| `adapters/oxce.mjs` | CDRE runtime planning and host-reference validation; preserve stock versus diagnostic engine roles |
| `browser.mjs` | CDRE browser entrypoint: gate OXCE preparation and expose the latest attempt's actual host observations |
| `install-oxce.mjs` | Install the experiment into a disposable, verified existing workshop assembly |
| `adapters/evoforge.mjs` | Project actual experience catalog, Vite manifest, explicit resource bindings and existing admission results |
| `inventory-evoforge.mjs` | Hash an emitted build and identify its exact payload inventory |
| `run-oxce-journey.mjs` | Reuse the real stock/ModLab journey and inspect the added boundary observations |

CDRE's OXCE browser module closure consists of `browser.mjs`, `core.mjs`,
`adapters/oxce.mjs` and `emscripten-contract.mjs`. Build-time projection lives in
`adapters/oxce-producer.mjs`, sharing validation helpers with the runtime
adapter without adding another runtime module or request. The packaging test
checks the actual emitted static import closure, file digests and selected
Blueprints; it is not a general dynamic-code audit. Runtime entrypoint paths,
Blueprint schema, profile IDs and host APIs are unchanged. The internal build-side
import of `projectOXCE` moves to the new producer module.

The common module is newly authored and has no imports. Existing OXCE acquisition,
CacheStorage verification, engine factory, virtual filesystem, native saves,
settings and safe session boundary remain in the existing host. The original host
and progressive-delivery source retain their existing license notices.

## Common contract

```js
const plan = resolve(manifest, {
  job: 'oxce.play',
  profile: 'oxce.stock.play',
  host: ['browser', 'wasm'],
  admittedRelease: policy.release,
  admittedProfiles: policy.admittedProfiles,
});
```

`manifest` contains `schema: 1`, an exact `release` identity, and three lists:

- `artifacts`: `{id, url, sha256, size, mediaType?}`.
- `components`: `{id, requires: [componentId], artifacts: [artifactId]}`.
- `profiles`: `{id, job, requires: [capabilityId], roots: [componentId]}`.

The caller supplies separate admission policy and observed prerequisites.
`admittedRelease` must match the manifest release. Merely copying an unverified
manifest's identity into that option is not qualification or authentication.
Publisher profile order supplies preference. An explicit profile never silently
falls back to a different engine or numerical backend.

The frozen, detached plan includes the selected job/profile/release, required
capabilities, dependency-first component IDs and every required artifact binding.
Identical bytes at two URLs retain both paths. `uniqueBytes` sums unique digests;
`materializedBytes` sums distinct URLs. These are declared payload estimates,
not measured transfer traffic, disk allocation or resident memory.

Malformed IDs, missing dependencies, reachable cycles, unsafe paths, identity
conflicts and unadmitted/incompatible profiles fail before a plan is returned.
Finite bounds are exported as `LIMITS`. No version-range solving is attempted.

## OXCE: actual host integration

The input is the existing public progressive workshop at commit
`7c0c0f6cdf41e0749976e402eb2868ec2e94aa13` and its pinned public inputs in
`../progressive-delivery/inputs.json`. The experiment reuses the measured stock
and ModLab packages; it does not rebuild or change their C++ engine semantics.

The installer verifies every existing package file before making a disposable
assembly change. It adds a small policy and the adapter modules to the launcher.
Detailed per-engine catalogs remain deferred until that engine is selected.
Each catalog is checked against the policy's exact size and SHA-256 before
resolution. The existing final service-worker index pins all added files.
Catalogs describe the payload inventory; their own control metadata is outside
that closure, avoiding recursive self-digests. The policy and final worker index
remain in the same authenticated publisher/origin trust boundary as the host.
This does not introduce a new update-signing or publisher trust system.

The selected plan is bound back to actual source/build/engine references before
the existing loader runs. Play requires stock; Debug and Validate require ModLab.
The host still verifies bytes, preserves ordinary saves and refuses stale builds.
The existing busy/session guard determines when another preparation may start.

`cedarStatus()` describes the **latest attempt**, not a persistent installed or
active inventory. A new request clears the prior receipt before asynchronous
acquisition. `prepared` is observed only after host input verification and verified
WASM/factory acquisition; `ready`, `running`, `exited` and `failed` come from host
callbacks. These observations do not constitute a production update state machine.

## EvoForge: actual build metadata consumer

The reviewed public source is `SemperSupra/EvoForge` at
`d7921292749802f470f2c4452b3c24690e3ed08b`. Builds and tests use its prescribed
Debian Trixie container:

```text
node:22-trixie-slim@sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6
```

Inside that environment, the consumer proof builds the actual application with
`VITE_ARENA_DUAL_BACKEND=0 node node_modules/vite/bin/vite.js build --manifest` and runs the existing
`scripts/split-arena-backend.mjs dist` step. The adapter consumes the resulting
`experiences.json`, `.vite/manifest.json` and a hashed emitted-file inventory.
The release identity binds the complete emitted inventory, not merely a name.

Vite static imports are followed; optional dynamic imports need an explicit job
binding. Non-Vite resources and workers are explicit/conservative bindings.
The adapter never promotes `plannedBackends`, infers readiness from a navigation
link, changes exact engine/replay identity or substitutes a numerical backend.
The existing `admission(backend, receipt)` function remains the source of
prerequisite eligibility, separately from release admission and initialization.

This consumer currently proves build-metadata projection and original admission
semantics. It does not wire a new loader into the deployed EvoForge launcher or
claim browser/device performance, offline completeness, minimum payload size or
cross-backend numerical parity.

## Reproduce and inspect

The public-only `.github/workflows/cedar-two-consumer-r0.yml` runs two independent
jobs on the exact candidate commit:

1. Common contract controls and an actual EvoForge build in the required container.
2. The real OXCE stock/ModLab workshop, interrupted required-WASM recovery, offline
   reopening, campaign save preservation and Cedar boundary observations.

The OXCE branch preserves the original first-mission/source gate. Successful
strategic/toolchain execution is not complete-game acceptance.

Local common/OXCE contract controls (no game engine):

```sh
node --test rdte/cedar/core.test.mjs rdte/cedar/emscripten-contract.test.mjs rdte/cedar/adapters/oxce.test.mjs
```

The EvoForge adapter test requires actual source/build paths and separately supplied
projection/admission release identities; missing inputs fail, rather than silently
skipping. Run it only in the prescribed environment. The workflow retains raw
logs, exact metadata, plans, runtime receipts, saves, screenshots, audio and the
tested OXCE assembly with corresponding source.

## Remaining lifecycle work

Automatic release discovery, authenticated update policy, prepared/active inventory,
quota and eviction policy, activation across tabs/processes, code rollback and
save-format compatibility require separate implementation and observed evidence.
This resolver does not implement those operations. Preserve the current engine
for a running session and keep mutable source/saves outside immutable artifacts.
Adoption into product mainlines and production release remain separate decisions.

## Emscripten descriptor increment

The OXCE adapter now requires an explicit `identity.emscriptenBuild` descriptor.
`describe-emscripten.py ENGINE_DIRECTORY` derives it from the two exact retained
stock/ModLab producer manifests and their matching executable bytes. This is a
bounded migration of existing artifacts, not a general compiler inspector. A
changed recipe, compiler, output mode or binary requires a newly reviewed producer
path and qualification; there is no silent legacy fallback.

The descriptor keeps three kinds of evidence separate:

- Original producer/toolchain provenance and audited build settings, including
  Emscripten 4.0.10, the ES factory, Asyncify and retained JavaScript host hooks.
- Measured factory/Wasm identities and the binary's one unshared wasm32 memory:
  4,096 initial and maximum pages, or 256 MiB declared linear memory. This says
  nothing about resident memory, allocation readiness or whole-program features.
- The existing host interface and the mandatory validation of complete, verified
  Wasm bytes in the actual browser before importing the factory.

The complete instruction-feature inventory stays **unknown**. Missing
`target_features` does not establish MVP-only code. `WebAssembly.validate` checks
the actual module without instantiation, and does not qualify subsequent memory
allocation or gameplay. Unknown worker, shared-memory, memory64, dynamic-link,
split-module and generated-data-loader profiles fail before import.

The installer preserves the original producer manifest, compiler identity and
compiled bytes. It adds the separately labeled descriptor derivation only to the
host engine entry, then regenerates the entry reference, release reference,
payload catalogs and final precache identity in dependency order. The existing
host still owns verified acquisition, filesystem preparation, start/exit and
saves. The common Cedar core is unchanged. The consumer validator depends on this
verified package boundary; it is not an authenticator for arbitrary unsigned
metadata.

`oxce.es-factory.prepared-files.v1` is an explicit host implementation capability
projected through the existing `profile.requires`. It is separate from the
WebAssembly prerequisite probe, exact release admission and actual module
validation. Runtime observations record the exact validated Wasm digest.

Reproduce the producer checks using the retained or newly assembled engine
directories containing the unchanged `source-manifest.json`, `openxcom.mjs` and
`openxcom.wasm`:

```sh
python3 rdte/cedar/describe-emscripten.py ASSEMBLY/engines/stock
python3 rdte/cedar/test-describe-emscripten.py ASSEMBLY/engines
```

The cloud workflow runs these actual-artifact checks before the unchanged
stock/ModLab journey. Synthetic fixture tests remain contract controls rather
than engine qualification. The new validation and metadata add some delivery and
startup work; no footprint or latency reduction is claimed by this increment.

EvoForge profiles now share a required notices component containing the emitted
root `LICENSE`. Every independently materialized plan retains it once, and a
missing file rejects projection. Arena does not acquire unrelated launcher or
Mosaic files merely to retain the notices.
