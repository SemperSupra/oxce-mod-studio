#!/usr/bin/env python3
"""Fail-closed checks and receipt for the source-built preview candidate.

Build only: this script never deploys and grants no authority. The content
pins below are the already-public R8 snapshot (84ff6491); a newer game
snapshot is an owner-gated promotion that must update these pins in the
same reviewed change, not slip past them.
"""
import hashlib
import json
import sys
from pathlib import Path

GAME_COMMIT = "84ff64919384049dae8bf1391332442a0e141ce7"
GAME_SOURCE_FILES = 64
GAME_BUILD_FILES = 99
GAME_ARCHIVE_SHA256 = "429a410b53914c414bc9bb79886b5ef678884d6b2b6948c643354bd473448153"
STOCK_COMMIT = "668880bb756852f0734cfe92e438e400080a2f4d"
MODLAB_COMMIT = "e9b79d6ebb76f1a14425f841736ffc874bd13baa"
ADAPTER_BLOBS = {
    "index.mjs": "6ad61a5db9341e68558b8727c0ced4a7ac117d29",
    "indexeddb.mjs": "17210edbbdde0c268884f0c9cd90ecf6918ea7b3",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_adapter(root):
    for name, blob in ADAPTER_BLOBS.items():
        raw = (root / name).read_bytes()
        actual = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
        require(actual == blob, f"workspace adapter blob mismatch: {name}")
    print(json.dumps({"workspaceAdapterBlobs": ADAPTER_BLOBS, "result": "PASS"}))


def engine_receipt(dist, variant):
    root = dist / variant
    manifest = json.loads((root / "runtime-engine.json").read_text())
    require(manifest["variant"] == variant, f"{variant}: variant mismatch")
    require(manifest["upstream"]["commit"] == STOCK_COMMIT, f"{variant}: stock pin mismatch")
    files = {f["path"]: f for f in manifest["files"]}
    require(len(files) == len(manifest["files"]), f"{variant}: duplicate manifest paths")
    for path, entry in files.items():
        target = root / path
        require(target.is_file() and target.stat().st_size == entry["size"]
                and sha256(target) == entry["sha256"], f"{variant}: file identity differs: {path}")
    require(manifest["wasmSha256"] == files["openxcom.wasm"]["sha256"], f"{variant}: wasm pin mismatch")
    require("corresponding-source.tar.gz" in files, f"{variant}: corresponding source absent")
    receipt = {
        "variant": variant,
        "files": len(files),
        "platformBuild": manifest["platformBuild"],
        "wasm": files["openxcom.wasm"],
        "factory": files["openxcom.mjs"],
        "correspondingSource": files["corresponding-source.tar.gz"],
        "resourceTreeSha256": manifest["resourceTreeSha256"],
        "manifestSha256": sha256(root / "runtime-engine.json"),
    }
    if variant == "modlab":
        overlay = manifest["instrumentation"]
        require(overlay["commit"] == MODLAB_COMMIT, "modlab: overlay is not the canonical commit")
        require(len(overlay["files"]) == 6, "modlab: overlay is not exactly six files")
        receipt["overlay"] = overlay
    return receipt


def receipt(content, dist, stage, output):
    snapshot = json.loads((content / "source-snapshot.json").read_text())
    build = json.loads((content / "game-build.json").read_text())
    require(snapshot["commit"] == build["source"]["commit"] == GAME_COMMIT,
            "content is not the pinned already-public snapshot")
    require(len(snapshot["files"]) == GAME_SOURCE_FILES, "unexpected game source file count")
    require(len(build["files"]) == GAME_BUILD_FILES, "unexpected game build file count")
    require(build["archive"]["sha256"] == GAME_ARCHIVE_SHA256,
            "rebuilt game archive differs from the R8 oracle")
    require(build["pipeline"]["exitCode"] == 3
            and build["pipeline"]["missionSourceGate"] == "BLOCKED",
            "diagnostic source gate changed")
    inventory = json.loads((stage / "preview-inventory.json").read_text())
    require(inventory["scope"] == "CLEAN_STATIC_WORKSHOP_STAGE"
            and inventory["deployment"] == "NOT_DEPLOYED", "stage scope changed")
    release = json.loads((stage / "preview/release.json").read_text())
    result = {
        "format": "oxce-mod-studio/source-build-receipt/v1",
        "deployment": "NOT_DEPLOYED",
        "inputs": {
            "stock": {"repository": "MeridianOXC/OpenXcom", "commit": STOCK_COMMIT},
            "modlab": {"repository": "SemperSupra/OpenXcom", "commit": MODLAB_COMMIT},
            "game": {"repository": "SemperSupra/oxce-mod-studio", "commit": GAME_COMMIT,
                     "note": "already-public R8 snapshot; no new game content"},
        },
        "content": {
            "sourceFiles": len(snapshot["files"]),
            "buildFiles": len(build["files"]),
            "sourceTreeSha256": snapshot["treeSha256"],
            "contentTreeSha256": build["contentTreeSha256"],
            "archive": build["archive"],
            "pipeline": build["pipeline"],
        },
        "engines": [engine_receipt(dist, "stock"), engine_receipt(dist, "modlab")],
        "stage": {
            "files": len(inventory["files"]),
            "bytes": sum(f["size"] for f in inventory["files"]),
            "inventorySha256": sha256(stage / "preview-inventory.json"),
            "releaseSha256": sha256(stage / "preview/release.json"),
            "qualification": release["qualification"],
        },
        "notRun": ["deployment", "complete campaign", "human/AT acceptance",
                   "firefox/webkit replay of this rebuilt stage"],
    }
    output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"stage": result["stage"], "deployment": "NOT_DEPLOYED"}))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "adapter":
        check_adapter(Path(sys.argv[2]))
    elif len(sys.argv) == 6 and sys.argv[1] == "receipt":
        receipt(*(Path(a) for a in sys.argv[2:]))
    else:
        raise SystemExit("usage: source-build-preview.py adapter DIR | "
                         "receipt CONTENT DIST STAGE OUTPUT_JSON")
