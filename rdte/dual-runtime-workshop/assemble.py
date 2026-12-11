#!/usr/bin/env python3
"""Assemble both measured browser engines using the existing workshop packager."""
import argparse
import base64
import hashlib
import importlib.util
import json
import subprocess
from pathlib import Path
from urllib.error import HTTPError


RECOVERED_ARCHIVES = {
    "stock": "3bf3d7756a97f8f4b2f5e339c732f6c581441a0baa9137b8d5f7a5eebe8721df",
    "modlab": "b32e69bcd379df35faf78d9635ad7e3269bdef8c3c1668eda807da6cc8e739dc",
}
RETAINED_SITE = {
    "artifact": 15938612150,
    "sha256": "a423d76d07ede63b2a9bd567b1bd541b4d69d7b6f571ba920dc6eb3594831d8e",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_archive(prep, variant, artifact, archive_hash, recovered):
    if recovered is None:
        locator = f"https://api.github.com/repos/{prep.REPO}/actions/artifacts/{artifact}/zip"
        try:
            raw = prep.get(locator)
        except HTTPError as error:
            if error.code not in (404, 410):
                raise
            raise SystemExit(
                f"{variant}: pinned Actions artifact {artifact} unavailable (HTTP {error.code}). "
                "Browser RDTE requires that archive or the explicitly selected verified recovery."
            ) from None
        expected = archive_hash
        provenance = {"kind": "actions-artifact", "artifact": artifact}
    else:
        raw = (recovered / f"{variant}.zip").read_bytes()
        expected = RECOVERED_ARCHIVES[variant]
        provenance = {
            "kind": "recovered-local",
            "historicalArtifact": artifact,
            "historicalArchiveSha256": archive_hash,
            "retainedSite": RETAINED_SITE,
        }
    require(hashlib.sha256(raw).hexdigest() == expected, f"{variant}: outer artifact identity")
    return raw, expected, provenance


def main(host, content, output, recovered=None):
    spec = importlib.util.spec_from_file_location("existing_prepare", host / "test/prepare-browser-app.py")
    prep = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(prep)
    output.mkdir()
    inputs = [
        ("stock", prep.ENGINE_ARTIFACT, prep.ENGINE_ARCHIVE_SHA, prep.ENGINE_MANIFEST_SHA),
        ("modlab", 15937617933, "21f7331ce02a38910601e43433a8d6ab7b5d42fbb2a1e0a622eca606dbc85f71",
         "d536bc783918aca4f61eb5cd49321211bcf04622ff546062f4d8140e2b558b7c"),
    ]
    engines, measured = [], []
    for variant, artifact, archive_hash, manifest_hash in inputs:
        raw, measured_archive, provenance = load_archive(prep, variant, artifact, archive_hash, recovered)
        directory = output / variant
        prep.extract(raw, directory)
        manifest = (directory / "runtime-engine.json").read_bytes()
        require(hashlib.sha256(manifest).hexdigest() == manifest_hash, f"{variant}: manifest identity")
        identity = json.loads(manifest)
        require(identity["variant"] == variant, f"{variant}: manifest variant")
        engines.append(str(directory.resolve()))
        measured.append({"variant": variant, "provenance": provenance, "archiveSha256": measured_archive,
                         "manifestSha256": manifest_hash, "wasmSha256": identity["wasmSha256"]})
    adapter = output / "workspace-adapter"
    adapter.mkdir()
    for name, blob in prep.ADAPTER_BLOBS.items():
        response = json.loads(prep.get(f"https://api.github.com/repos/{prep.REPO}/git/blobs/{blob}"))
        data = base64.b64decode(response["content"])
        require(hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest() == blob,
                f"{name}: adapter blob identity")
        (adapter / name).write_bytes(data)
    build = json.loads((content / "game-build.json").read_text())
    require(build["source"]["commit"] == "d9f00356aa0e1e18935ca246ac3aa05babf3206b", "Game source commit identity")
    require(build["archive"]["sha256"] == "ee79622513430605c5d4ee7575d60caf6300877eee43f7d2e93ff4ad67a4dd32",
            "Game archive identity")
    require(build["pipeline"]["exitCode"] == 3 and build["pipeline"]["missionSourceGate"] == "BLOCKED",
            "Diagnostic source gate")
    config = {"contentDirectory": str(content.resolve()), "workspaceAdapterDirectory": str(adapter.resolve()),
              "engineDirectories": engines, "outputDirectory": str((output / "site").resolve()), "allowDiagnostic": True}
    config_path = output / "package-config.json"
    config_path.write_text(json.dumps(config, indent=2) + "\n")
    receipt = {"engines": measured, "sourceCommit": build["source"]["commit"], "gameArchiveSha256": build["archive"]["sha256"],
               "adapterCommit": prep.ADAPTER_COMMIT, "adapterBlobs": prep.ADAPTER_BLOBS, "sourceGate": "BLOCKED"}
    subprocess.run(["node", str(host / "package-app.mjs"), str(config_path)], check=True)
    (output / "assembly-inputs.json").write_text(json.dumps(receipt, indent=2) + "\n")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runtime_host", type=Path)
    parser.add_argument("content", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--recovered-engines", type=Path, help="directory with verified stock.zip and modlab.zip")
    args = parser.parse_args()
    main(args.runtime_host.resolve(), args.content.resolve(), args.output.resolve(), args.recovered_engines)
