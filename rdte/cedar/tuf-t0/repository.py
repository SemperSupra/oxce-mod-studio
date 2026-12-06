"""Cedar T0 original fixture using official python-tuf 7.0.1 roles/client.
Only this module builds the in-memory ephemeral signing repository; no keys persist.
"""
from __future__ import annotations

import hashlib
import json
import threading
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from securesystemslib.signer import CryptoSigner
from tuf.api.metadata import (
    MetaFile, Metadata, Root, Snapshot, TargetFile, Targets, Timestamp
)

def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def compact(value: object) -> bytes:
    return (json.dumps(value, separators=(",", ":"), sort_keys=True) + "\n").encode()

def expires(days: float) -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0) + timedelta(days=days)

class OriginalTUFRepository:
    """Disposable single-publisher HTTP test repository: no network or private assets."""
    target_name = "cabins/stable.json"

    def __init__(self) -> None:
        self.signers = {
            name: CryptoSigner.generate_ecdsa()
            for name in ("root-a", "root-b", "targets", "snapshot", "timestamp")
        }
        root = Metadata(Root(version=1, expires=expires(365), consistent_snapshot=True))
        for name in ("root-a", "root-b"):
            root.signed.add_key(self.signers[name].public_key, "root")
        root.signed.roles["root"].threshold = 2
        for role in ("targets", "snapshot", "timestamp"):
            root.signed.add_key(self.signers[role].public_key, role)
        root.sign(self.signers["root-a"])
        root.sign(self.signers["root-b"], append=True)
        assert root.signed.get_root_verification_result(
            None, root.signed_bytes, root.signatures
        ), "Official two-of-two root threshold not satisfied"
        self.root = root
        self.bootstrap = root.to_bytes()
        self.stages: dict[int, dict] = {}
        self.files = {"/metadata/1.root.json": self.bootstrap}
        self.override: dict[str, bytes] = {}
        self.requests: list[dict] = []
        self._http = None
        self._thread = None
        self.current = 1

    def _metadata(self, name: str, signed, signer=None):
        value = Metadata(signed)
        value.sign(signer or self.signers[name])
        return value

    def make_stage(self, version: int, target: str, release: str, pin: str,
                   *, signer=None, expired_timestamp=False, mislink_targets=False):
        assert version >= 1 and target in ("v1", "v2")
        body = compact({
            "schema": "cedar.tuf-target-t0/v1",
            "channel": "stable",
            "sequence": version,
            "target": target,
            "release": release,
            "blueprintSha256": pin,
        })
        target_file = TargetFile.from_data(self.target_name, body, ["sha256"])
        target_md = self._metadata(
            "targets", Targets(version=version, expires=expires(21),
                               targets={self.target_name: target_file}),
            signer=signer
        )
        target_bytes = target_md.to_bytes()
        target_file_ref = MetaFile.from_data(version, target_bytes, ["sha256"])
        if mislink_targets:
            target_file_ref.hashes["sha256"] = "0" * 64
        snapshot_md = self._metadata(
            "snapshot", Snapshot(version=version, expires=expires(7),
                                 meta={"targets.json": target_file_ref})
        )
        snapshot_bytes = snapshot_md.to_bytes()
        stamp_md = self._metadata(
            "timestamp", Timestamp(
                version=version,
                expires=expires(-1 if expired_timestamp else 1),
                snapshot_meta=MetaFile.from_data(version, snapshot_bytes, ["sha256"])
            )
        )
        timestamp_bytes = stamp_md.to_bytes()
        target_uri = "/targets/cabins/" + target_file.hashes["sha256"] + ".stable.json"
        files = {
            f"/metadata/{version}.targets.json": target_bytes,
            f"/metadata/{version}.snapshot.json": snapshot_bytes,
            target_uri: body,
        }
        self.files.update(files)
        self.stages[version] = {
            "version": version,
            "target": target,
            "payload": body,
            "target_uri": target_uri,
            "targets": target_bytes,
            "snapshot": snapshot_bytes,
            "timestamp": timestamp_bytes,
            "files": files,
            "targetHash": digest(body),
            "metadataHashes": {
                "targets": digest(target_bytes),
                "snapshot": digest(snapshot_bytes),
                "timestamp": digest(timestamp_bytes)
            },
        }
        return self.stages[version]

    def select(self, version: int):
        assert version in self.stages
        self.current = version

    def rotate_root(self):
        old = self.root
        rotated = deepcopy(old)
        rotated.signed.version = 2
        rotated.signed.expires = expires(365)
        next_root = [CryptoSigner.generate_ecdsa(), CryptoSigner.generate_ecdsa()]
        for role in ("root-a", "root-b"):
            rotated.signed.revoke_key(self.signers[role].public_key.keyid, "root")
        for signer in next_root:
            rotated.signed.add_key(signer.public_key, "root")
        assert rotated.signed.roles["root"].threshold == 2
        # Both *old* and *new* root thresholds must authenticate the transition.
        rotated.sign(self.signers["root-a"])
        rotated.sign(self.signers["root-b"], append=True)
        rotated.sign(next_root[0], append=True)
        rotated.sign(next_root[1], append=True)
        assert rotated.signed.get_root_verification_result(
            old.signed, rotated.signed_bytes, rotated.signatures
        )
        self.files["/metadata/2.root.json"] = rotated.to_bytes()
        return rotated

    def start(self):
        owner = self
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):
                return
            def do_GET(self):
                path = urlparse(self.path).path
                if path == "/metadata/timestamp.json":
                    data = owner.stages[owner.current]["timestamp"]
                else:
                    data = owner.files.get(path)
                data = owner.override.get(path, data)
                status = 200 if data is not None else 404
                owner.requests.append({"path": path, "status": status, "bytes": len(data or b"")})
                self.send_response(status)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(data or b"")))
                self.end_headers()
                if data:
                    self.wfile.write(data)
        self._http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._thread = threading.Thread(target=self._http.serve_forever, daemon=True)
        self._thread.start()
        return "http://127.0.0.1:" + str(self._http.server_port) + "/"

    def stop(self):
        if self._http is not None:
            self._http.shutdown()
            self._http.server_close()
            self._thread.join(timeout=5)
