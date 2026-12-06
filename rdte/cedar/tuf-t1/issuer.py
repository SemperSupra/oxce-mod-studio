#!/usr/bin/env python3
"""Cedar T1 public issuer artifact, one independent CI job.

Upstream real python-tuf 7.0.1 roles from the qualified T0 donor. Ephemeral
private signer objects are only in process memory, never serialized or exported.
No root of trust is authorized merely by retrieving this repository artifact.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tuf-t0"))
from repository import OriginalTUFRepository, digest  # noqa: E402

ROOT_SHA_V1 = "5e41b66455c8ee3c63819a65296c06ccfb08e7c4ea377860ab5837b3ea34fd0e"
ROOT_SHA_V2 = "3dd4016ca0d4f3e96e1c7e9fbb45a7d8a26417cb619a3bce6e1d56a8bbae1e6a"

def verify_original(sites: Path, tag: str, expected: str) -> dict:
    src = sites / tag
    producer = json.loads((src / "producer.json").read_bytes())
    blueprint_bytes = (src / "blueprint.json").read_bytes()
    assert digest(blueprint_bytes) == expected
    assert producer["pin"] == expected
    bp = json.loads(blueprint_bytes)
    assert bp["schema"] == 1 and bp["release"] == producer["release"]
    assert len(bp["artifacts"]) == 11 and len(bp["profiles"]) == 8
    for item in bp["artifacts"]:
        rel = Path(item["url"])
        assert not rel.is_absolute() and ".." not in rel.parts
        file = (src / rel).resolve(strict=True)
        assert file.is_relative_to(src.resolve()) and file.is_file()
        bytes_data = file.read_bytes()
        assert len(bytes_data) == item["size"] and digest(bytes_data) == item["sha256"]
    return {"target": tag, "release": bp["release"], "pin": expected, "verifiedObjects": 11}

def run() -> None:
    sites = Path(sys.argv[1]).resolve(strict=True)
    public = Path(sys.argv[2]).resolve()
    evidence = Path(sys.argv[3]).resolve()
    public.mkdir(parents=True, exist_ok=False)
    evidence.mkdir(parents=True, exist_ok=True)
    v1 = verify_original(sites, "v1", ROOT_SHA_V1)
    v2 = verify_original(sites, "v2", ROOT_SHA_V2)
    repo = OriginalTUFRepository()
    root1 = repo.bootstrap
    # Deliberately separate roles, all 2-of-2 Root signatures independently checked.
    assert repo.root.signed.roles["root"].threshold == 2
    stage1 = repo.make_stage(1, "v1", v1["release"], v1["pin"])
    stage2 = repo.make_stage(2, "v2", v2["release"], v2["pin"])
    stage3 = repo.make_stage(3, "v1", v1["release"], v1["pin"])
    rotated = repo.rotate_root()
    assert rotated.signed.version == 2
    assert rotated.signed.get_root_verification_result(
        repo.root.signed, rotated.signed_bytes, rotated.signatures
    )
    # All public repository roles, public roots, immutable signed targets only.
    for path, data in repo.files.items():
        dest = public / path.lstrip("/")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    for version, stage in repo.stages.items():
        dest = public / "stages" / str(version) / "timestamp.json"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(stage["timestamp"])
    (public / "bootstrap").mkdir()
    (public / "bootstrap" / "1.root.json").write_bytes(root1)
    for entry in (v1, v2):
        shutil.copytree(sites / entry["target"], public / "cabins" / entry["target"])
    public_manifest = {
        "scope": "CEDAR_T1_SEPARATE_PUBLISHER_PUBLIC_ONLY",
        "rootSha256": digest(root1),
        "rotatedRootSha256": digest(repo.files["/metadata/2.root.json"]),
        "rootThreshold": 2,
        "roleSeparation": ["root", "targets", "snapshot", "timestamp"],
        "consistentSnapshots": True,
        "targets": [
            {"generation": stage["version"], "target": stage["target"], "release": (v1 if stage["target"] == "v1" else v2)["release"],
             "pin": (v1 if stage["target"] == "v1" else v2)["pin"],
             "targetSha256": stage["targetHash"],
             "targetUri": stage["target_uri"],
             "roleHashes": stage["metadataHashes"]}
            for stage in (stage1, stage2, stage3)
        ],
        "cabins": [v1, v2],
        "privateKeysExported": False,
        "productionRoot": False,
        "trustRootTransport": "SEPARATE_WORKFLOW_OUTPUT_NOT_INDEPENDENT_OPERATOR",
    }
    (public / "publisher.json").write_text(json.dumps(public_manifest, indent=2) + "\n")
    (evidence / "issuer.json").write_text(json.dumps(public_manifest, indent=2) + "\n")
    print(json.dumps({"scope": public_manifest["scope"],
                      "rootSha256": public_manifest["rootSha256"],
                      "roleVersions": [1, 2, 3], "targetSha256s":
                      [row["targetSha256"] for row in public_manifest["targets"]],
                      "cabins": [v1["release"], v2["release"]],
                      "privateKeysExported": False}))

if __name__ == "__main__":
    run()
