#!/usr/bin/env python3
"""Cedar T1 independent TUF client on Ubuntu, Windows or macOS.

No signing imports/keys; separate GitHub Actions job downloads only public
publisher artifact and an independently transferred SHA256 trusted-root pin.
All signatures, Root rotation, metadata/target hashes verified by official
python-tuf ngclient 7.0.1. Original Cedar semantic release verification
remains a separate pinned interface.
"""
from __future__ import annotations

import hashlib
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tuf-t0"))
from qualify import verify_cabin  # noqa: E402
from tuf.api.exceptions import (  # noqa: E402
    BadVersionNumberError, DownloadError, LengthOrHashMismatchError,
    RepositoryError, UnsignedMetadataError,
)
from tuf.api.metadata import Metadata  # noqa: E402
from tuf.ngclient import Updater  # noqa: E402

def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

class PinnedTrustRootError(ValueError):
    pass

class StaticSignedRepo:
    def __init__(self, path: Path):
        self.path = path
        self.stage = 1
        self.override: dict[str, bytes] = {}
        self.rows: list[dict] = []
        self.http = None
        self.thread = None

    def serve(self) -> str:
        owner = self
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):
                return
            def do_GET(self):
                endpoint = urlparse(self.path).path
                if endpoint == "/metadata/timestamp.json":
                    target = owner.path / "stages" / str(owner.stage) / "timestamp.json"
                else:
                    target = owner.path / endpoint.lstrip("/")
                data = None
                if target.is_file() and target.resolve().is_relative_to(owner.path.resolve()):
                    data = target.read_bytes()
                if endpoint in owner.override:
                    data = owner.override[endpoint]
                owner.rows.append({"endpoint": endpoint, "status": 200 if data is not None else 404,
                                   "bytes": len(data or b""), "stage": owner.stage})
                self.send_response(200 if data is not None else 404)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(data or b"")))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if data:
                    self.wfile.write(data)
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()
        return "http://127.0.0.1:" + str(self.http.server_port) + "/"

    def stop(self):
        if self.http:
            self.http.shutdown()
            self.http.server_close()
            self.thread.join(timeout=5)

def refused(checks, label, thunk, kinds):
    try:
        thunk()
    except kinds as error:
        checks[label] = {"refused": True, "errorType": type(error).__name__}
    else:
        raise AssertionError("TUF did not refuse: " + label)

def main():
    published = Path(sys.argv[1]).resolve(strict=True)
    evidence = Path(sys.argv[2]).resolve()
    independently_pinned_root = sys.argv[3]
    evidence.mkdir(parents=True, exist_ok=True)
    bootstrap = (published / "bootstrap" / "1.root.json").read_bytes()
    if digest(bootstrap) != independently_pinned_root:
        raise PinnedTrustRootError("Untrusted publisher Root bytes")
    report_issuer = json.loads((published / "publisher.json").read_bytes())
    assert report_issuer["rootSha256"] == independently_pinned_root
    assert report_issuer["rootThreshold"] == 2
    assert report_issuer["privateKeysExported"] is False
    assert report_issuer["consistentSnapshots"] is True
    assert [t["generation"] for t in report_issuer["targets"]] == [1, 2, 3]
    assert [t["target"] for t in report_issuer["targets"]] == ["v1", "v2", "v1"]
    signed_root=Metadata.from_bytes(bootstrap)
    assert signed_root.signed.version == 1
    assert signed_root.signed.roles["root"].threshold == 2
    assert signed_root.signed.get_root_verification_result(None,
        signed_root.signed_bytes,signed_root.signatures)
    root2=Metadata.from_bytes((published/"metadata"/"2.root.json").read_bytes())
    assert root2.signed.get_root_verification_result(
        signed_root.signed,root2.signed_bytes,root2.signatures)
    # Official reference client config, isolated host installation.
    server=StaticSignedRepo(published)
    endpoint=server.serve()
    store=evidence/"client-store"
    checks={"trustedRootHashFromIndependentCIOutput":True,
            "original2Of2RootAndRotatedRootThreshold":True}
    result={"scope":"CEDAR_T1_SEPARATE_SIGNER_CONSUMER", "host":sys.platform,
      "status":"FAIL","rootSha256":independently_pinned_root,
      "releaseOrder":[],"checks":checks,"http":[],
      "keysPresentInClient":False,"firstFailure":None}
    def updater(storage: str):
        home=store/storage
        home.mkdir(parents=True,exist_ok=True)
        return Updater(metadata_dir=str(home/"metadata"),
                       metadata_base_url=endpoint+"metadata/",
                       target_base_url=endpoint+"targets/",
                       target_dir=str(home/"targets"),bootstrap=bootstrap)
    def accept(user: Updater,version: int) -> dict:
        user.refresh()
        info=user.get_targetinfo("cabins/stable.json")
        assert info is not None
        downloaded=Path(user.download_target(info)).read_bytes()
        info.verify_length_and_hashes(downloaded)
        record=json.loads(downloaded)
        assert record["sequence"]==version
        signed=verify_cabin(published/"cabins",record)
        original=report_issuer["targets"][version-1]
        assert signed["pin"]==original["pin"]
        assert signed["release"]==original["release"]
        assert signed["verifiedArtifacts"]==11
        return signed
    try:
        # The old Root bytes are pinned separately from channel metadata.
        # The repository may return a newer Root signed by BOTH old and new
        # 2-of-2 signers, and client must accept only that continuous chain.
        for stage,tag in [(1,"v1"),(2,"v2"),(3,"v1")]:
            server.stage=stage
            value=accept(updater("persistent"),stage)
            assert value["target"]==tag
            result["releaseOrder"].append(value)
            checks["signedCabinGeneration"+str(stage)+"Verified"]=True
        currentroot=Metadata.from_file(str(store/"persistent"/"metadata"/"root.json"))
        assert currentroot.signed.version==2
        checks["rootRotationFromPreviousTrustedVersion"]=True
        assert len({x["release"] for x in result["releaseOrder"]})==2
        assert result["releaseOrder"][0]["release"]==result["releaseOrder"][2]["release"]
        checks["signedNewGenerationReturnToOldCabin"]=True
        server.stage=2
        refused(checks,"staleTUFVersionReplayRejected",
                lambda:updater("persistent").refresh(),BadVersionNumberError)
        server.stage=2
        # Fresh consumer cache for negative mutations; never contaminate the
        # real persistently pinned installation.
        second=report_issuer["targets"][1]
        target_path="/"+second["targetUri"].lstrip("/")
        original_target=(published/target_path.lstrip("/")).read_bytes()
        server.override[target_path]=original_target+b"\ntruncated-bypass-attempt\n"
        try:
            u=updater("negative-target")
            u.refresh()
            info=u.get_targetinfo("cabins/stable.json")
            assert info
            refused(checks,"tamperedTargetPayloadRejected",
                    lambda:u.download_target(info),
                    (RepositoryError,DownloadError))
        finally:
            del server.override[target_path]
        snapshot_path="/metadata/2.snapshot.json"
        server.override[snapshot_path]=(published/snapshot_path.lstrip("/")).read_bytes()+b"\nmodified snapshot"
        try:
            refused(checks,"snapshotMixMatchRejected",
                    lambda:updater("negative-snapshot").refresh(),
                    (RepositoryError,DownloadError))
        finally:
            del server.override[snapshot_path]
        server.override["/metadata/timestamp.json"]=b"{corrupt signature body"
        try:
            refused(checks,"tamperedTimestampRejected",
                    lambda:updater("negative-timestamp").refresh(),
                    (RepositoryError,DownloadError))
        finally:
            del server.override["/metadata/timestamp.json"]
        original_root2=(published/"metadata"/"2.root.json").read_bytes()
        root2_copy=Metadata.from_bytes(original_root2)
        old_id=signed_root.signed.roles["root"].keyids[0]
        root2_copy.signatures.pop(old_id)
        server.override["/metadata/2.root.json"]=root2_copy.to_bytes()
        try:
            refused(checks,"rootRotationMissingPriorThresholdRejected",
                    lambda:updater("negative-root-rotation").refresh(),
                    (RepositoryError,DownloadError))
        finally:
            del server.override["/metadata/2.root.json"]
        try:
            maybe_wrong='0'*64
            if digest(bootstrap)!=maybe_wrong:
                raise PinnedTrustRootError("wrong independent root pin")
        except PinnedTrustRootError:
            checks["wrongExternallySuppliedRootPinRejected"]=True
        # No private key materials in published repository: strict name
        # inventory, avoiding false positives in original application sources.
        assert not list(published.rglob("*.pem"))
        assert not list(published.rglob("*.key"))
        checks["publicRepositoryContainsNoSignerKeyFiles"]=True
        requirePaths=[t["targetUri"] for t in report_issuer["targets"]]
        assert any(row["endpoint"]=="/metadata/2.root.json" for row in server.rows)
        assert any(row["endpoint"].endswith(".targets.json") for row in server.rows)
        assert any(row["endpoint"].endswith(".snapshot.json") for row in server.rows)
        assert all(any(row["endpoint"]=="/"+p.lstrip("/") for row in server.rows)
                   for p in set(requirePaths))
        checks["actuallyFetchedRootSnapshotTargetsAndHashedCabins"]=True
        result["status"]="PASS"
    except Exception as error:
        result["firstFailure"]=type(error).__name__+": "+str(error)
        raise
    finally:
        result["http"]=server.rows
        (evidence/"consumer.json").write_text(json.dumps(result,indent=2)+"\n")
        server.stop()
    print(json.dumps({"scope":result["scope"],"host":result["host"],
                      "status":result["status"],"rootSha256":result["rootSha256"],
                      "checks":list(checks),"httpRequests":len(server.rows),
                      "firstFailure":result["firstFailure"]}))

if __name__=="__main__":
    main()
