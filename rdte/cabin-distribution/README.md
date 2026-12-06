# Cedar: first Cabin distribution implementation

Build/distribution side of the Cedar ecosystem. Nothing here is loaded into
the resident CDRE runtime. Compose the existing producer output, the existing
Cedar manifest/resolver, local files and ordinary HTTP; no new package manager.

```sh
node rdte/cabin-distribution/store.mjs pack DIST STORE BLUEPRINT.json
# Supply the exact expected Blueprint SHA-256 via an independently trusted channel.
node rdte/cabin-distribution/store.mjs materialize BLUEPRINT.json TRUSTED_SHA256 STORE NEW_DIRECTORY
node rdte/cabin-distribution/store.mjs materialize BLUEPRINT.json TRUSTED_SHA256 https://mirror.example/ NEW_DIRECTORY
```

The generated full-distribution Blueprint uses the existing schema, derived from
the complete emitted inventory (including control files, notices and corresponding
source when present). It is a distribution-level closure, not a second manually
authored product manifest, capability admission, or a replacement for the existing
product Blueprints. The content identity is derived from paths, hashes and sizes.
The object store uses objects/SHA256, independent of provider. Mirrors serve
those exact files; no custom server is needed. HTTP is accepted only on loopback.
The expected Blueprint SHA-256 must come from a trusted source; the same-origin
file digest alone does not authenticate a publisher or authorize an update.

Pack uses an exclusive trusted build/store directory, verifies existing objects
before reuse, and emits the Blueprint only after all objects are present. Materialize
uses an exclusive trusted parent directory, verifies each object once, restores
all original paths, re-inventories and renames a fresh staging directory into place.
It refuses an existing destination and discards failed staging. No in-place update,
concurrent hostile filesystem writer, signed update policy, remote authentication,
runtime hot swap, native executable-mode preservation, or secure production cache
is claimed. This is a bounded static-site distribution prototype (1 GiB total,
existing resolver limits); temporary copies are not physical storage savings.
Remote retrieval checks byte length and digest before admission. No secrets in URLs.

The public workflow performs independent real OXCE and EvoForge repetitions,
reusing exact qualified source/package identities; records cold and no-op pack,
local/HTTP restore, object/request counts, corruption/missing/redirect/oversize,
wrong pin, path traversal and existing destination controls. It then executes
the existing stock/ModLab and EvoForge product oracles against restored files.
EvoForge production smoke covers CPU Mosaic and static Arena routes, not GPU
qualification. Both object-store artifacts are experimental and time-limited;
do not promote them to permanent hosting or release without separate qualification.

## Direct origin (R2)

The same verified distribution reader can serve logical Cabin paths directly
from the digest object store, without reconstructing the full site:

```sh
node rdte/cabin-distribution/origin.mjs BLUEPRINT.json TRUSTED_SHA256 STORE 8080
```

Open the returned loopback HTTP URL. The origin binds only 127.0.0.1, resolves
only exact Blueprint paths, verifies object length/digest before each response,
and uses path-specific content types. Unknown paths fail; missing or corrupted
objects fail closed. Local and already-supported HTTPS object sources use the
same verified reader. This is a read-only experimental static-site origin, not
production hosting, a remote service, executable installer or a browser CAS
cache. It does not expose a store directory listing or download arbitrary paths.
Only GET and HEAD are supported; no Range, general SPA fallback, TLS hosting,
authentication, untrusted concurrent filesystem writers or memory budget proof.

The OXCE cloud experiment recovers the exact retained PR71 store, not an
extracted full site. Its existing campaign/offline oracle uses the direct origin
and reads four exact metadata files through the same verified reader. Those
oracle-only reads are recorded separately from actual browser responses. The
existing service worker remains path-based; no network deduplication claim is
made for alias requests. The EvoForge regression compares identical original
and restored builds, preserving all five Mosaic routes and 80 ready cards each.
Static Arena routes are checked separately from live graphics admission; a
genuinely unavailable backend must not advertise runnable actions. No synthetic
successful GPU probe or actual GPU initialization claim.
