#!/usr/bin/env python3
"""Independent TUF T1 cross-OS consumer evidence gate; stdlib only."""
from __future__ import annotations
import json
import sys
from pathlib import Path
root=Path(sys.argv[1]).resolve(strict=True)
out=Path(sys.argv[2]).resolve()
out.mkdir(parents=True,exist_ok=True)
issuer=json.loads((root/"issuer"/"issuer.json").read_text())
assert issuer["scope"]=="CEDAR_T1_SEPARATE_PUBLISHER_PUBLIC_ONLY"
assert issuer["rootThreshold"]==2
assert issuer["consistentSnapshots"] is True
assert issuer["privateKeysExported"] is False
assert len(issuer["targets"])==3
assert [x["target"] for x in issuer["targets"]]==["v1","v2","v1"]
assert issuer["targets"][0]["release"]==issuer["targets"][2]["release"]
assert issuer["targets"][0]["release"]!=issuer["targets"][1]["release"]
expected={
 "trustedRootHashFromIndependentCIOutput",
 "original2Of2RootAndRotatedRootThreshold",
 "signedCabinGeneration1Verified","signedCabinGeneration2Verified",
 "signedCabinGeneration3Verified",
 "rootRotationFromPreviousTrustedVersion",
 "signedNewGenerationReturnToOldCabin",
 "staleTUFVersionReplayRejected",
 "tamperedTargetPayloadRejected",
 "snapshotMixMatchRejected","tamperedTimestampRejected",
 "rootRotationMissingPriorThresholdRejected",
 "wrongExternallySuppliedRootPinRejected",
 "publicRepositoryContainsNoSignerKeyFiles",
 "actuallyFetchedRootSnapshotTargetsAndHashedCabins"
}
hosts=[("linux-amd64","linux"),("windows-amd64","win32"),("macos-arm64","darwin")]
rows=[]
for label,platform in hosts:
    file=root/f"cedar-t1-{label}-consumer-evidence"/"consumer.json"
    r=json.loads(file.read_text())
    assert r["scope"]=="CEDAR_T1_SEPARATE_SIGNER_CONSUMER"
    assert r["status"]=="PASS", (label,r["firstFailure"])
    assert r["rootSha256"]==issuer["rootSha256"],label
    assert r["host"]==platform,(label,r["host"])
    assert r["keysPresentInClient"] is False
    assert set(r["checks"])==expected,{"missing":expected-set(r["checks"])}
    for name in expected:
        value=r["checks"][name]
        if isinstance(value,dict) and "refused" in value:
            assert value["refused"] is True and value.get("errorType")!= "AssertionError", (label,name)
        else:
            assert value is True,(label,name)
    assert len(r["releaseOrder"])==3
    for target,stage in zip(r["releaseOrder"],issuer["targets"]):
        assert target["release"]==stage["release"]
        assert target["pin"]==stage["pin"]
        assert target["verifiedArtifacts"]==11
        assert target["uniqueDigestObjects"]>0
    assert len(r["http"])>=15
    reqs={x["endpoint"] for x in r["http"]}
    assert "/metadata/2.root.json" in reqs
    assert "/metadata/timestamp.json" in reqs
    assert "/metadata/1.snapshot.json" in reqs
    assert "/metadata/2.snapshot.json" in reqs
    assert "/metadata/3.snapshot.json" in reqs
    assert any(p.startswith("/targets/cabins/") for p in reqs)
    rows.append({"host":label,"rootSha256":r["rootSha256"],
      "controls":len(r["checks"]),"generationOrder":[x["pin"] for x in r["releaseOrder"]],
      "actualHTTPRequests":len(r["http"])})
result={
 "scope":"CEDAR_T1_INDEPENDENT_ISSUER_CONSUMER_OS_MATRIX",
 "status":"PASS","publisherRootSha256":issuer["rootSha256"],
 "rootSigningThreshold":2,"crossJobKeyIsolation":True,
 "publisherAndConsumersDifferentHostedJobs":True,
 "consumerOperatingSystems":rows,
 "allThreeUseSameSignedCabinReleaseSequence":True,
 "totalControls":len(expected)*3,
 "productionKeyCustody":False,
 "productionIndependentTrustRoot":False,
 "browserResidentTUF":False,"physicalDeviceLease":False,
 "fullOXCEGame":False
}
(out/"matrix.json").write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps(result))
