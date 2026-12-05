#!/usr/bin/env python3
"""Assemble both measured browser engines using the existing workshop packager."""
import base64, hashlib, importlib.util, json, subprocess, sys
from pathlib import Path

def main(host, content, output):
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
        raw = prep.get(f"https://api.github.com/repos/{prep.REPO}/actions/artifacts/{artifact}/zip")
        assert hashlib.sha256(raw).hexdigest() == archive_hash, f"{variant}: outer artifact identity"
        directory = output / variant
        prep.extract(raw, directory)
        manifest = (directory / "runtime-engine.json").read_bytes()
        assert hashlib.sha256(manifest).hexdigest() == manifest_hash, f"{variant}: manifest identity"
        identity = json.loads(manifest)
        assert identity["variant"] == variant
        engines.append(str(directory.resolve()))
        measured.append({"variant": variant, "artifact": artifact, "archiveSha256": archive_hash,
                         "manifestSha256": manifest_hash, "wasmSha256": identity["wasmSha256"]})
    adapter = output / "workspace-adapter"
    adapter.mkdir()
    for name, blob in prep.ADAPTER_BLOBS.items():
        response = json.loads(prep.get(f"https://api.github.com/repos/{prep.REPO}/git/blobs/{blob}"))
        data = base64.b64decode(response["content"])
        assert hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest() == blob
        (adapter / name).write_bytes(data)
    build = json.loads((content / "game-build.json").read_text())
    assert build["source"]["commit"] == "d9f00356aa0e1e18935ca246ac3aa05babf3206b"
    assert build["archive"]["sha256"] == "ee79622513430605c5d4ee7575d60caf6300877eee43f7d2e93ff4ad67a4dd32"
    assert build["pipeline"]["exitCode"] == 3 and build["pipeline"]["missionSourceGate"] == "BLOCKED"
    config = {"contentDirectory": str(content.resolve()), "workspaceAdapterDirectory": str(adapter.resolve()),
              "engineDirectories": engines, "outputDirectory": str((output / "site").resolve()), "allowDiagnostic": True}
    config_path = output / "package-config.json"
    config_path.write_text(json.dumps(config, indent=2) + "\n")
    receipt = {"engines": measured, "sourceCommit": build["source"]["commit"], "gameArchiveSha256": build["archive"]["sha256"],
               "adapterCommit": prep.ADAPTER_COMMIT, "adapterBlobs": prep.ADAPTER_BLOBS, "sourceGate": "BLOCKED"}
    (output / "assembly-inputs.json").write_text(json.dumps(receipt, indent=2) + "\n")
    subprocess.run(["node", str(host / "package-app.mjs"), str(config_path)], check=True)

if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("usage: assemble.py RUNTIME_HOST_DIR CONTENT_DIR NEW_OUTPUT_DIR")
    main(*(Path(x).resolve() for x in sys.argv[1:]))
