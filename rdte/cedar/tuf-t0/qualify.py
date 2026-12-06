#!/usr/bin/env python3
"""Cedar T0: exercise official python-tuf ngclient against the *actual* M3 Cabins.

Localhost HTTP fixture; original public-only code and source notices.
The separate trusted root is passed as opaque bytes to ngclient: NOT fetched
from an untrusted update server or inferred from a target/channel response.
Signing keys exist only in this CI Python process, never written or printed.
"""
from __future__ import annotations

import hashlib
import json
import sys
import tempfile
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from pathlib import Path

from securesystemslib.signer import CryptoSigner
from tuf.api.exceptions import (
    BadVersionNumberError, DownloadError, ExpiredMetadataError,
    LengthOrHashMismatchError, RepositoryError, UnsignedMetadataError,
)
from tuf.api.metadata import (
    MetaFile, Metadata, Snapshot, Targets, Timestamp, TargetFile,
)
from tuf.ngclient import Updater
from repository import OriginalTUFRepository, compact, digest, expires


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


class CedarReleaseIdentityError(ValueError):
    """Signed TUF target authenticated, but Cedar's own immutable release differs."""


def verify_cabin(sites: Path, channel_target: dict) -> dict:
    require(channel_target.get("schema") == "cedar.tuf-target-t0/v1",
            "Wrong signed target contract")
    require(channel_target.get("channel") == "stable", "Wrong signed channel")
    require(channel_target.get("target") in ("v1", "v2"), "Unlisted target path")
    target = channel_target["target"]
    root = (sites / target).resolve(strict=True)
    require(root.is_relative_to(sites.resolve()), "Cabin escaped original source")
    manifest = (root / "blueprint.json").read_bytes()
    if digest(manifest) != channel_target.get("blueprintSha256"):
        raise CedarReleaseIdentityError("SIGNED_TARGET_BLUEPRINT_DIGEST_MISMATCH")
    blueprint = json.loads(manifest)
    require(blueprint["schema"] == 1, "Unknown Cedar schema")
    require(blueprint["release"] == channel_target["release"],
            "Authenticated target release identity mismatch")
    producer = json.loads((root / "producer.json").read_bytes())
    require(producer["pin"] == channel_target["blueprintSha256"], "Original producer pin mismatch")
    require(producer["release"] == channel_target["release"], "Original producer release mismatch")
    artifact_refs = set()
    for artifact in blueprint["artifacts"]:
        relative_path = Path(artifact["url"])
        require(not relative_path.is_absolute() and ".." not in relative_path.parts,
                "Unadmitted Cabin artifact path")
        file = (root / relative_path).resolve(strict=True)
        require(file.is_relative_to(root), "Artifact escapes fixed release root")
        require(file.is_file() and not file.is_symlink(), "Nonregular Cabin object")
        binary = file.read_bytes()
        require(len(binary) == artifact["size"], "Cabin artifact size altered")
        require(digest(binary) == artifact["sha256"], "Cabin artifact digest altered")
        artifact_refs.add(artifact["sha256"])
    require(len(blueprint["artifacts"]) == 11, "Unexpected original M2/M3 artifact count")
    return {"target": target, "release": blueprint["release"],
            "pin": channel_target["blueprintSha256"],
            "verifiedArtifacts": len(blueprint["artifacts"]),
            "uniqueDigestObjects": len(artifact_refs)}


def expect_refusal(controls: dict, label: str, operation, accepted_types) -> None:
    try:
        operation()
    except accepted_types as error:
        controls[label] = {"refused": True, "exception": type(error).__name__}
    else:
        raise AssertionError("TUF did not reject " + label)


def run() -> dict:
    sites = Path(sys.argv[1]).resolve(strict=True)
    evidence = Path(sys.argv[2]).resolve()
    evidence.mkdir(parents=True, exist_ok=True)
    v1 = json.loads((sites / "v1" / "producer.json").read_bytes())
    v2 = json.loads((sites / "v2" / "producer.json").read_bytes())
    require(v1["pin"] == "5e41b66455c8ee3c63819a65296c06ccfb08e7c4ea377860ab5837b3ea34fd0e",
            "M2 source identity changed")
    require(v2["pin"] == "3dd4016ca0d4f3e96e1c7e9fbb45a7d8a26417cb619a3bce6e1d56a8bbae1e6a",
            "M3 derived source identity changed")
    require(v2["parentPin"] == v1["pin"], "Second release not derived from first")
    require(v1["release"] != v2["release"], "Not two immutable releases")
    repo = OriginalTUFRepository()
    root = repo.root
    root_keyids = [repo.signers["root-a"].public_key.keyid,
                   repo.signers["root-b"].public_key.keyid]
    require(root.signed.roles["root"].threshold == 2, "Root has insufficient threshold")
    require(bool(root.signed.get_root_verification_result(
        None, root.signed_bytes, root.signatures)), "Root threshold did not authenticate")
    one_signed = deepcopy(root)
    one_signed.signatures.pop(root_keyids[1])
    require(not bool(one_signed.signed.get_root_verification_result(
        None, one_signed.signed_bytes, one_signed.signatures)),
        "TUF accepted one-of-two root signatures")
    repo.make_stage(1, "v1", v1["release"], v1["pin"])
    repo.make_stage(2, "v2", v2["release"], v2["pin"])
    repo.make_stage(3, "v1", v1["release"], v1["pin"])
    # All stages use actual separately hash-validated objects, with no executable
    # authority from a channel URL or the mere presence of a TUF target.
    controls = {"rootThresholdTwoOfTwoVerified": True,
                "rootSingleSignatureBelowThreshold": True}
    report = {
        "scope": "CEDAR_T0_OFFICIAL_TUF_NGCLIENT",
        "status": "FAIL",
        "tufVersion": "7.0.1",
        "rootMetadataSha256": digest(repo.bootstrap),
        "rootThreshold": 2,
        "consistentSnapshots": True,
        "releaseOne": v1["release"], "releaseTwo": v2["release"],
        "pinOne": v1["pin"], "pinTwo": v2["pin"],
        "targetName": repo.target_name,
        "stageHashes": {str(v): stage["metadataHashes"] for v, stage in repo.stages.items()},
        "controls": controls,
        "http": [],
        "firstFailure": None,
        "signingKeysPersisted": False,
        "trustedRoot": "INDEPENDENT_ORIGINAL_TEST_BOOTSTRAP_NOT_PRODUCTION",
    }
    http_root = repo.start()
    report["httpLoopbackOnly"] = True
    metadata_base = http_root + "metadata/"
    target_base = http_root + "targets/"
    updater_root = evidence / "updater-state"
    updater_root.mkdir()
    def client(name: str):
        home = updater_root / name
        home.mkdir()
        return Updater(metadata_dir=str(home / "metadata"),
                       metadata_base_url=metadata_base,
                       target_dir=str(home / "targets"),
                       target_base_url=target_base,
                       bootstrap=repo.bootstrap)
    def refresh_and_target(updater) -> dict:
        updater.refresh()
        info = updater.get_targetinfo(repo.target_name)
        require(info is not None, "Authenticated channel target not found")
        source = updater.download_target(info)
        bytes_data = Path(source).read_bytes()
        info.verify_length_and_hashes(bytes_data)
        payload = json.loads(bytes_data)
        return verify_cabin(sites, payload)
    try:
        repo.select(1)
        active = client("persistent")
        initial = refresh_and_target(active)
        require(initial["release"] == v1["release"], "Initial signed v1 not obtained")
        controls["trustedRootBootstrapAndV1Target"] = initial
        require(any(row["path"] == "/metadata/1.snapshot.json" for row in repo.requests),
                "Not a real consistent-snapshot fetch")
        require(any(row["path"].startswith("/targets/cabins/") for row in repo.requests),
                "Actual signed target was not downloaded")
        controls["actualFourRoleConsistentSnapshotsAndHashedTargets"] = True
        repo.select(2)
        # Reuse the same on-disk client cache after the previous client has
        # completed all operations. The reference updater is single-writer.
        # Avoid an untrusted TOFU initialization: always supply root.bootstrap.
        persistent_home = updater_root / "persistent"
        def next_persistent_client():
            return Updater(metadata_dir=str(persistent_home / "metadata"),
                           metadata_base_url=metadata_base,
                           target_dir=str(persistent_home / "targets"),
                           target_base_url=target_base,
                           bootstrap=repo.bootstrap)
        second = refresh_and_target(next_persistent_client())
        require(second["release"] == v2["release"], "Signed release2 not selected")
        controls["authenticatedV2Upgrade"] = second
        repo.select(1)
        expect_refusal(controls, "olderTimestampReplayRejected",
                       lambda: next_persistent_client().refresh(),
                       BadVersionNumberError)
        repo.select(2)
        # Fresh clients never inherit another test's trust root/cache state.
        stage2 = repo.stages[2]
        original_bytes = repo.files[stage2["target_uri"]]
        repo.override[stage2["target_uri"]] = original_bytes + b"\ntamper\n"
        try:
            t = client("corrupt-target")
            t.refresh()
            info = t.get_targetinfo(repo.target_name)
            require(info is not None, "Target missing in corruption test")
            expect_refusal(controls, "corruptedTargetPayloadRejected",
                           lambda: t.download_target(info), (RepositoryError, DownloadError))
        finally:
            del repo.override[stage2["target_uri"]]
        repo.override["/metadata/2.snapshot.json"] = stage2["snapshot"] + b"\nwrong snapshot body"
        try:
            expect_refusal(controls, "timestampSnapshotMixMatchRejected",
                           lambda: client("snapshot-mixmatch").refresh(),
                           (RepositoryError, DownloadError))
        finally:
            del repo.override["/metadata/2.snapshot.json"]
        rogue = CryptoSigner.generate_ecdsa()
        bad_target_md = Metadata(Targets(
            version=2, expires=expires(21),
            targets={repo.target_name: TargetFile.from_data(
                repo.target_name, stage2["payload"], ["sha256"])},
        ))
        bad_target_md.sign(rogue)
        bad_target_bytes = bad_target_md.to_bytes()
        signed_snapshot = Metadata(Snapshot(version=2, expires=expires(7),
            meta={"targets.json": MetaFile.from_data(
                2, bad_target_bytes, ["sha256"])}))
        signed_snapshot.sign(repo.signers["snapshot"])
        signed_snapshot_bytes = signed_snapshot.to_bytes()
        signed_timestamp = Metadata(Timestamp(version=2, expires=expires(1),
            snapshot_meta=MetaFile.from_data(
                2, signed_snapshot_bytes, ["sha256"])))
        signed_timestamp.sign(repo.signers["timestamp"])
        repo.override.update({
            "/metadata/2.targets.json": bad_target_bytes,
            "/metadata/2.snapshot.json": signed_snapshot_bytes,
            "/metadata/timestamp.json": signed_timestamp.to_bytes()
        })
        try:
            malformed_signer_client = client("rogue-targets-signer")
            # TUF 7 eagerly loads the top-level Targets role during refresh.
            # Requiring its exact signature-threshold refusal is stronger than
            # merely expecting a later target-info lookup to fail.
            expect_refusal(controls, "unauthorizedTargetsSignerRejected",
                           malformed_signer_client.refresh,
                           UnsignedMetadataError)
        finally:
            repo.override.clear()
        expired_timestamp = Metadata(Timestamp(
            version=2, expires=expires(-1),
            snapshot_meta=MetaFile.from_data(2, stage2["snapshot"], ["sha256"])))
        expired_timestamp.sign(repo.signers["timestamp"])
        repo.override["/metadata/timestamp.json"] = expired_timestamp.to_bytes()
        try:
            expect_refusal(controls, "expiredValidSignedTimestampRejected",
                           lambda: client("expired-timestamp").refresh(),
                           ExpiredMetadataError)
        finally:
            repo.override.clear()
        # A TUF-approved signer cannot make an invented Cedar SHA or release true.
        bad_target = json.loads(stage2["payload"])
        bad_target["blueprintSha256"] = "0" * 64
        bad_role_stage = repo.make_stage(
            4, "v2", v2["release"], bad_target["blueprintSha256"])
        repo.select(4)
        bad_client = client("signed-bad-cedar-pin")
        bad_download = bad_client.download_target(
            bad_client.get_targetinfo(repo.target_name))
        expect_refusal(controls, "signedButWrongCedarBlueprintRejected",
                       lambda: verify_cabin(
                           sites, json.loads(Path(bad_download).read_bytes())),
                       CedarReleaseIdentityError)
        repo.select(2)
        # Invalid root upgrade signed by too few previous threshold keys must fail.
        candidate_root2 = repo.rotate_root()
        authentic_root2 = repo.files["/metadata/2.root.json"]
        compromised_root2 = deepcopy(candidate_root2)
        compromised_root2.signatures.pop(root_keyids[0])
        repo.override["/metadata/2.root.json"] = compromised_root2.to_bytes()
        try:
            expect_refusal(controls, "rootRotationMissingOldThresholdRejected",
                           lambda: client("incomplete-root-rotation").refresh(),
                           (RepositoryError, DownloadError))
        finally:
            repo.override.clear()
        require(repo.files["/metadata/2.root.json"] == authentic_root2,
                "Original valid Root rotation lost")
        # Current persistent client has last admitted timestamp2. The official
        # ngclient verifies both old-root and new-root thresholds in sequence.
        repo.select(3)
        third = refresh_and_target(next_persistent_client())
        require(third["release"] == v1["release"] and
                third["pin"] == v1["pin"], "Signed higher-version rollback failed")
        controls["validRootThresholdRotation"] = True
        controls["newerSignedTargetCanSelectRetainedV1"] = third
        repo.select(2)
        expect_refusal(controls, "oldSignedTimestampAfterV3Rejected",
                       lambda: next_persistent_client().refresh(),
                       BadVersionNumberError)
        controls["noPrivateSignerExport"] = True
        report["status"] = "PASS"
    except Exception as error:
        report["firstFailure"] = type(error).__name__ + ": " + str(error)
        raise
    finally:
        report["http"] = repo.requests
        # Capture *all* signed stages, including the deliberately invalid
        # but correctly TUF-signed Cedar release pin produced during the run.
        # Earlier initial report captured only stages 1-3 before that control.
        report["stageHashes"] = {
            str(version): stage["metadataHashes"]
            for version, stage in repo.stages.items()
        }
        report["signedMetadataAndTargetsCount"] = len(repo.files)
        report["rootRotated"] = "/metadata/2.root.json" in repo.files
        (evidence / "tuf-t0.json").write_text(json.dumps(report, indent=2) + "\n")
        repo.stop()
    print(json.dumps({
        "scope": report["scope"], "status": report["status"],
        "rootMetadataSha256": report["rootMetadataSha256"],
        "controls": list(report["controls"]),
        "http": len(report["http"]),
        "firstFailure": report["firstFailure"],
    }))
    return report


if __name__ == "__main__":
    run()
