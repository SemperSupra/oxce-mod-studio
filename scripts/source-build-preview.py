#!/usr/bin/env python3
"""Fail-closed checks, receipt and readback plan for the source-built preview.

This script never deploys and grants no authority. The content pins below are
the combined 137-file Signal Frontier source and strategic-profile prototype in
signal-frontier/ (license boundary documented in signal-frontier.snapshot.json). A newer
game snapshot is an owner-gated promotion that must update these pins in the
same reviewed change, not slip past them.
"""
import hashlib
import json
import sys
from pathlib import Path

GAME_SOURCE_FILES = 137
GAME_BUILD_FILES = 155
GAME_ARCHIVE_SHA256 = "915e7752a34646bc1f0683dc4d56195a19db7b2410cad65ad542914a29cf985b"
GAME_ARCHIVE_SIZE = 12354253
GAME_SOURCE_TREE_SHA256 = "cbdff60154ae0682a4e5a8078c1672e573024b404c8eb9eccc460d42b8cf39a3"
GAME_CONTENT_TREE_SHA256 = "7c3478b6e7c0252bd74db3c6785904f8f5cd38802575b22629558f51d06b7c82"
GAME_GATE = "PASS_RUNTIME_UNVERIFIED"
STOCK_COMMIT = "668880bb756852f0734cfe92e438e400080a2f4d"
MODLAB_COMMIT = "e9b79d6ebb76f1a14425f841736ffc874bd13baa"
ADAPTER_BLOBS = {
    "index.mjs": "8df28e8af9be3574d177ba94956dec6fe76c6857",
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


def check_snapshot(root, manifest_path, source_list):
    manifest = json.loads(manifest_path.read_text())
    records = {f["path"]: f for f in manifest["files"]}
    require(len(records) == len(manifest["files"]) == GAME_SOURCE_FILES,
            "snapshot manifest is not exactly the pinned file count")
    require(manifest["treeSha256"] == GAME_SOURCE_TREE_SHA256, "snapshot tree pin changed")
    require(manifest["fileCount"] == GAME_SOURCE_FILES, "snapshot manifest fileCount differs")
    require(manifest["bytes"] == sum(record["size"] for record in records.values()),
            "snapshot manifest byte total differs")
    require(manifest["expectedBuild"] == {
        "buildFiles": GAME_BUILD_FILES,
        "archiveSha256": GAME_ARCHIVE_SHA256,
        "archiveSize": GAME_ARCHIVE_SIZE,
        "contentTreeSha256": GAME_CONTENT_TREE_SHA256,
        "pipelineExitCode": 0,
        "missionSourceGate": GAME_GATE,
    }, "snapshot expectedBuild differs from pinned release contract")
    actual = {}
    for path in sorted(root.rglob("*")):
        require(not path.is_symlink(), f"symlink in snapshot: {path}")
        if path.is_file():
            actual[path.relative_to(root).as_posix()] = path
    require(set(actual) == set(records), "snapshot file set differs from manifest (extras or missing)")
    for name, record in records.items():
        require(actual[name].stat().st_size == record["size"]
                and sha256(actual[name]) == record["sha256"], f"snapshot identity differs: {name}")
    pairs = sorted([name, record["sha256"]] for name, record in records.items())
    tree = hashlib.sha256(json.dumps(pairs, separators=(",", ":"),
                                     ensure_ascii=False).encode()).hexdigest()
    require(tree == GAME_SOURCE_TREE_SHA256, "recomputed snapshot tree differs")
    source_list.write_text(json.dumps(sorted(records), indent=2) + "\n")
    print(json.dumps({"snapshotFiles": len(records), "treeSha256": tree, "result": "PASS"}))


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
    if "bundles" in manifest:
        bundle_receipts = []
        for bundle in manifest["bundles"]:
            require(bundle["wasm"] in files and bundle["factory"] in files,
                    f"{variant}: bundle files absent: {bundle['id']}")
            require(files[bundle["wasm"]]["sha256"] == bundle["wasmSha256"],
                    f"{variant}: bundle wasm pin mismatch: {bundle['id']}")
            require(files[bundle["factory"]]["sha256"] == bundle["factorySha256"],
                    f"{variant}: bundle factory pin mismatch: {bundle['id']}")
            bundle_receipts.append({"id": bundle["id"], "asyncModel": bundle["asyncModel"],
                                    "wasm": files[bundle["wasm"]], "factory": files[bundle["factory"]]})
        receipt["bundles"] = bundle_receipts
    if variant == "modlab":
        overlay = manifest["instrumentation"]
        require(overlay["commit"] == MODLAB_COMMIT, "modlab: overlay is not the canonical commit")
        require(len(overlay["files"]) == 6, "modlab: overlay is not exactly six files")
        receipt["overlay"] = overlay
    return receipt


def receipt(content, dist, stage, output, expected_commit):
    snapshot = json.loads((content / "source-snapshot.json").read_text())
    build = json.loads((content / "game-build.json").read_text())
    # The tree hash is the content identity; the commit is the public checkout
    # that contained the snapshot (PR head, or main on push/dispatch).
    require(len(expected_commit) == 40 and snapshot["commit"] == build["source"]["commit"] == expected_commit,
            "content commit is not the checked-out public commit")
    require(snapshot["treeSha256"] == build["source"]["treeSha256"] == GAME_SOURCE_TREE_SHA256,
            "content is not the pinned snapshot tree")
    require(len(snapshot["files"]) == GAME_SOURCE_FILES, "unexpected game source file count")
    require(len(build["files"]) == GAME_BUILD_FILES, "unexpected game build file count")
    require(build["archive"]["sha256"] == GAME_ARCHIVE_SHA256
            and build["archive"]["size"] == GAME_ARCHIVE_SIZE,
            "rebuilt game archive differs from the pinned candidate")
    require(build["contentTreeSha256"] == GAME_CONTENT_TREE_SHA256, "content tree differs")
    require(build["pipeline"]["exitCode"] == 0
            and build["pipeline"]["missionSourceGate"] == GAME_GATE,
            "source gate changed")
    inventory = json.loads((stage / "preview-inventory.json").read_text())
    require(inventory["scope"] == "CLEAN_STATIC_WORKSHOP_STAGE"
            and inventory["deployment"] == "NOT_DEPLOYED", "stage scope changed")
    release = json.loads((stage / "preview/release.json").read_text())
    # Cross-join content/dist identities into the stage actually packaged.
    staged_build = json.loads((stage / "preview/content/game-build.json").read_text())
    require(staged_build["archive"] == build["archive"]
            and staged_build["contentTreeSha256"] == GAME_CONTENT_TREE_SHA256
            and staged_build["source"]["treeSha256"] == GAME_SOURCE_TREE_SHA256,
            "staged content differs from the built content")
    require(release["qualification"]["sourceGate"] == GAME_GATE
            and release["qualification"]["completeGame"] == "NOT_QUALIFIED",
            "staged qualification changed")
    engines = [engine_receipt(dist, "stock"), engine_receipt(dist, "modlab")]
    staged = {f["path"]: f for f in inventory["files"]}
    for engine in engines:
        wasm = staged[f"preview/engines/{engine['variant']}/openxcom.wasm"]
        require(wasm["sha256"] == engine["wasm"]["sha256"] and wasm["size"] == engine["wasm"]["size"],
                f"staged {engine['variant']} wasm differs from dist")
        for bundle in engine.get("bundles", []):
            staged_wasm = staged[f"preview/engines/{engine['variant']}/{bundle['wasm']['path']}"]
            require(staged_wasm["sha256"] == bundle["wasm"]["sha256"] and staged_wasm["size"] == bundle["wasm"]["size"],
                    f"staged {engine['variant']} bundle {bundle['id']} wasm differs from dist")
    result = {
        "format": "oxce-mod-studio/source-build-receipt/v1",
        "deployment": "NOT_DEPLOYED",
        "inputs": {
            "stock": {"repository": "MeridianOXC/OpenXcom", "commit": STOCK_COMMIT},
            "modlab": {"repository": "SemperSupra/OpenXcom", "commit": MODLAB_COMMIT},
            "game": {"repository": "SemperSupra/oxce-mod-studio", "commit": expected_commit,
                     "path": "signal-frontier", "treeSha256": GAME_SOURCE_TREE_SHA256,
                     "note": "chapters I-IV and strategic-profile development prototype; see snapshot licenseNotice"},
        },
        "content": {
            "sourceFiles": len(snapshot["files"]),
            "buildFiles": len(build["files"]),
            "sourceTreeSha256": snapshot["treeSha256"],
            "contentTreeSha256": build["contentTreeSha256"],
            "archive": build["archive"],
            "pipeline": build["pipeline"],
        },
        "engines": engines,
        "stage": {
            "files": len(inventory["files"]),
            "bytes": sum(f["size"] for f in inventory["files"]),
            "inventorySha256": sha256(stage / "preview-inventory.json"),
            "releaseSha256": sha256(stage / "preview/release.json"),
            "qualification": release["qualification"],
        },
        "notRun": ["deployment (this receipt is written before any deploy job)",
                   "complete campaign", "independently driven tactical play",
                   "native desktop builds", "balance", "audio acceptance",
                   "human/AT acceptance", "firefox/webkit replay of this stage"],
    }
    output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"stage": result["stage"], "deployment": "NOT_DEPLOYED"}))


def readback(stage, output):
    inventory = json.loads((stage / "preview-inventory.json").read_text())
    require(inventory["scope"] == "CLEAN_STATIC_WORKSHOP_STAGE"
            and inventory["deployment"] == "NOT_DEPLOYED", "stage scope changed")
    records = {f["path"]: f for f in inventory["files"]}
    release = json.loads((stage / "preview/release.json").read_text())
    precache = json.loads((stage / "preview/precache.json").read_text())
    require(release["qualification"]["sourceGate"] == GAME_GATE
            and release["qualification"]["completeGame"] == "NOT_QUALIFIED",
            "readback stage qualification changed")
    probes = [
        ("", "index.html", "text/html"),
        ("preview/", "preview/index.html", "text/html"),
        ("preview/release.json", "preview/release.json", "application/json"),
        ("preview/precache.json", "preview/precache.json", "application/json"),
        ("preview/sw.js", "preview/sw.js", "javascript"),
    ]
    for engine in release["engines"]:
        entry = json.loads((stage / "preview" / engine["manifest"]["url"]).read_text())
        path = f"preview/engines/{engine['id']}/{entry['wasm']['url']}"
        probes.append((path, path, "application/wasm"))
    for source in release["sourceDownloads"]:
        path = f"preview/{source['parts'][0]['url'].split('.parts/')[0]}.download.json"
        probes.append((path, path, "application/json"))
    plan = [{"url": url, "size": records[path]["size"],
             "sha256": records[path]["sha256"], "type": mime}
            for url, path, mime in probes]
    with output.open("x", encoding="utf-8") as stream:
        json.dump({"release": precache["release"], "probes": plan}, stream, indent=2)
        stream.write("\n")
    print(json.dumps({"release": precache["release"], "probes": len(plan)}))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "adapter":
        check_adapter(Path(sys.argv[2]))
    elif len(sys.argv) == 5 and sys.argv[1] == "snapshot":
        check_snapshot(*(Path(a) for a in sys.argv[2:]))
    elif len(sys.argv) == 7 and sys.argv[1] == "receipt":
        receipt(*(Path(a) for a in sys.argv[2:6]), sys.argv[6])
    elif len(sys.argv) == 4 and sys.argv[1] == "readback":
        readback(*(Path(a) for a in sys.argv[2:]))
    else:
        raise SystemExit("usage: source-build-preview.py adapter DIR | "
                         "snapshot DIR MANIFEST_JSON SOURCE_LIST_JSON | "
                         "receipt CONTENT DIST STAGE OUTPUT_JSON COMMIT | "
                         "readback STAGE OUTPUT_JSON")
