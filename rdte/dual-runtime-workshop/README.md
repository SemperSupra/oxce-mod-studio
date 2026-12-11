# Dual-runtime browser workshop qualification

This workcell exercises the existing actual workshop host and measured stock/ModLab WASM artifacts. It does not introduce another engine, runtime abstraction, or game. It proves stock → ModLab debug → ModLab validation → stock restoration through ordinary browser input and native engine saves, exact source/build identities, correlated real traces and captured PCM. Validation must leave the saved campaign unchanged. Source gate remains BLOCKED; this is strategic diagnostic preview qualification, not tactical play, complete game, human listening or deployment acceptance. Reuses existing assembly and browser audio helpers. The public workflow runs on a reviewed positive projection and no private hosted runner.

The hosted run uses the pinned Actions artifacts. If GitHub removes an input, assembly reports the affected variant and artifact ID and leaves the browser step unexecuted. An operator with the two verified archives reconstructed from retained site artifact `15938612150` can run:

```sh
python3 rdte/dual-runtime-workshop/assemble.py rdte/runtime-host CONTENT NEW_OUTPUT --recovered-engines RECOVERED
```

`RECOVERED` contains `stock.zip` and `modlab.zip`. Assembly verifies the two recovery ZIP digests and the unchanged original manifest digests, then passes the payload to the existing workshop packager. The receipt records the recovered envelope identity and its historical provenance after successful packaging.
