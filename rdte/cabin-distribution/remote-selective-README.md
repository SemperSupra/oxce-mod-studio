# Cedar C6 — actual remotely selected Cabin object acquisition

Real OXCE stock consumer. R5 selected serving already proved the exact
stock-only closure (1006 paths, 996 digest objects, 5 corresponding-source parts).
This batch acquires that closure from the **original complete retained digest
store over disposable HTTP** without pre-copying every object to the receiver.
The full source object store is recovered on the separate origin side only;
do not count that test setup as client transfer.

Reuse the publisher-pinned full Blueprint, existing selectStock() and the
existing Cedar distribution schema (toBlueprint). Distinct selected manifest
is a derived projection, not a second hand-maintained product Blueprint.
The receiver writes a new exact selected Blueprint plus only required
digest objects to staging, verifies every object, then atomically renames
the selected store. Missing/redirected/truncated/corrupt content must
fail and leave no partial selected store. Separate pin required. The exact
native stock/offline and original saved-campaign oracle then executes from
the newly selected store, without an origin containing ModLab assets.

Limits: source server is disposable loopback HTTP; local trusted Blueprint
pin is supplied through independent test input, not signed publication.
Test output includes the original stock control metadata, which still
advertises ModLab as a non-runnable option. This is a **selected transport
subset**, not a product-release manifest rewrite. Full-source rights and
notices are retained; service-worker cache is still path keyed in this C6
comparison. No deployment, private source projection, physical disk
benchmark, GPU qualification, generalized dynamic dependency discovery or
release acceptance is implied.
