#!/usr/bin/env python3
"""Independent structural oracle of actual TUF ngclient receipts from T0."""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve(strict=True)
result = json.loads((root / "tuf-t0.json").read_text())
assert result["scope"] == "CEDAR_T0_OFFICIAL_TUF_NGCLIENT"
assert result["status"] == "PASS", result["firstFailure"]
assert result["tufVersion"] == "7.0.1"
assert result["rootThreshold"] == 2
assert result["consistentSnapshots"] is True
assert result["rootRotated"] is True
assert result["signingKeysPersisted"] is False
assert result["rootMetadataSha256"] and len(result["rootMetadataSha256"]) == 64
assert result["releaseOne"] != result["releaseTwo"]
assert result["pinOne"] == "5e41b66455c8ee3c63819a65296c06ccfb08e7c4ea377860ab5837b3ea34fd0e"
assert result["pinTwo"] == "3dd4016ca0d4f3e96e1c7e9fbb45a7d8a26417cb619a3bce6e1d56a8bbae1e6a"
expected = {
 "rootThresholdTwoOfTwoVerified",
 "rootSingleSignatureBelowThreshold",
 "trustedRootBootstrapAndV1Target",
 "actualFourRoleConsistentSnapshotsAndHashedTargets",
 "authenticatedV2Upgrade",
 "olderTimestampReplayRejected",
 "corruptedTargetPayloadRejected",
 "timestampSnapshotMixMatchRejected",
 "unauthorizedTargetsSignerRejected",
 "expiredValidSignedTimestampRejected",
 "signedButWrongCedarBlueprintRejected",
 "rootRotationMissingOldThresholdRejected",
 "validRootThresholdRotation",
 "newerSignedTargetCanSelectRetainedV1",
 "oldSignedTimestampAfterV3Rejected",
 "noPrivateSignerExport",
}
checks = result["controls"]
assert set(checks) == expected, {"missing": sorted(expected - set(checks)),
                                 "extra": sorted(set(checks) - expected)}
for name in expected:
    value = checks[name]
    if isinstance(value, dict) and "refused" in value:
        assert value["refused"] is True, name
        if name == "signedButWrongCedarBlueprintRejected":
            assert value["exception"] == "CedarReleaseIdentityError", name
        else:
            assert value["exception"] != "AssertionError", name
    elif isinstance(value, dict):
        assert value["verifiedArtifacts"] == 11, name
        assert value["uniqueDigestObjects"] > 0
    else:
        assert value is True, name
assert checks["trustedRootBootstrapAndV1Target"]["pin"] == result["pinOne"]
assert checks["authenticatedV2Upgrade"]["pin"] == result["pinTwo"]
assert checks["newerSignedTargetCanSelectRetainedV1"]["pin"] == result["pinOne"]
requests = result["http"]
assert len(requests) >= 20
paths = [r["path"] for r in requests]
assert "/metadata/timestamp.json" in paths
assert "/metadata/1.root.json" in paths or "/metadata/2.root.json" in paths
assert any(p.endswith(".targets.json") for p in paths)
assert any(p.endswith(".snapshot.json") for p in paths)
assert any(p.startswith("/targets/cabins/") for p in paths)
stages = result["stageHashes"]
assert set(stages) == {"1", "2", "3", "4"}
for h in stages.values():
    assert set(h) == {"targets", "snapshot", "timestamp"}
    for val in h.values():
        assert len(val) == 64 and val.isascii()
no_secrets = json.dumps(result, sort_keys=True)
assert "PRIVATE KEY-----" not in no_secrets
assert "BEGIN EC PRIVATE KEY" not in no_secrets
out = {
 "scope": "CEDAR_T0_INDEPENDENT_REFERENCE_TUF_ORACLE",
 "status": "PASS", "referenceImplementation": "python-tuf 7.0.1",
 "passedControls": len(expected), "rootSigningThreshold": 2,
 "realHTTPRequests": len(requests), "snapshotsConsistent": True,
 "targetReleaseOrder": [result["releaseOne"], result["releaseTwo"],
                        result["releaseOne"]],
 "rootRotationQualified": True,
 "productionKeyCustody": False, "secureTrustedTime": False,
 "clientAcrossPhysicalDevices": False, "nativeOrGameMigration": False,
 "slsaProvenance": False,
}
(root / "terminal.json").write_text(json.dumps(out, indent=2) + "\n")
print(json.dumps(out))
