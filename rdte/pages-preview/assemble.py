#!/usr/bin/env python3
"""Reassemble an exact retained workshop with separately pinned new envelopes."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import tarfile
import tempfile
import zipfile

from successor import compare_successor

STAGE_SHA = "326d18ec932e50f6e7c9969a4e0aa93a53d212265ddc5f38ca6d3f30592b8c28"
GAME_COMMIT = "84ff64919384049dae8bf1391332442a0e141ce7"
BUILD_SHA = "429a410b53914c414bc9bb79886b5ef678884d6b2b6948c643354bd473448153"
ENGINES = {
    "stock": (
        "b61e549d7f938f2b496e01f17678961645581ba09dba64ba5b3a5781388b21b2",
        "802b6d685e4802ab6ee5f5b3dc32db011b5d050cc1286247b222b49452ab64a7",
        856,
    ),
    "modlab": (
        "ad412c2d05087a1e04fc7c8dd7a04960d28d6f1d1075948ebe1a0a583c5bc896",
        "bf080c8286b1357507beae3a735390d47e3ba9960ad45f2f59db966fb1bf2fc3",
        857,
    ),
}
ADAPTER = {
    "index.mjs": "6ad61a5db9341e68558b8727c0ced4a7ac117d29",
    "indexeddb.mjs": "17210edbbdde0c268884f0c9cd90ecf6918ea7b3",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def safe_path(member):
    path = PurePosixPath(member)
    require(path.parts and path.as_posix() == member and not path.is_absolute()
            and ".." not in path.parts and "\\" not in member and ":" not in member,
            f"Unsafe member: {member}")
    return path


def extract_engine(archive_path, variant, dest):
    archive_sha, manifest_sha, count = ENGINES[variant]
    require(sha(archive_path) == archive_sha, f"Unexpected proposed {variant} ZIP")
    with zipfile.ZipFile(archive_path) as archive:
        raw = archive.read("runtime-engine.json")
        require(hashlib.sha256(raw).hexdigest() == manifest_sha, "Engine manifest mismatch")
        manifest = json.loads(raw)
        files = {f["path"]: f for f in manifest["files"]}
        require(manifest["variant"] == variant and len(files) == len(manifest["files"]) == count,
                "Engine inventory mismatch")
        require(len(archive.infolist()) == count + 1 and
                set(archive.namelist()) == set(files) | {"runtime-engine.json"},
                "Unexpected ZIP members")
        for name, metadata in files.items():
            path = safe_path(name)
            info = archive.getinfo(name)
            require(stat.S_IFMT(info.external_attr >> 16) == stat.S_IFREG
                    and info.file_size == metadata["size"], "Unexpected member mode or size")
            target = dest.joinpath(*path.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, target.open("xb") as output:
                shutil.copyfileobj(source, output)
            require(sha(target) == metadata["sha256"], f"Engine member changed: {name}")
        (dest / "runtime-engine.json").write_bytes(raw)


def recover_content(stage, content, workspace):
    source = json.loads(stage.read("preview/content/source-snapshot.json"))
    build = json.loads(stage.read("preview/content/game-build.json"))
    require(source["commit"] == build["source"]["commit"] == GAME_COMMIT
            and source["treeSha256"] == build["source"]["treeSha256"]
            and len(source["files"]) == 64 and len(build["files"]) == 99
            and build["archive"]["sha256"] == BUILD_SHA
            and build["pipeline"]["exitCode"] == 3
            and build["pipeline"]["missionSourceGate"] == "BLOCKED", "Unexpected game identity or gate")
    objects = content / "objects"
    objects.mkdir(parents=True)
    for entry in source["files"] + build["files"] + [build["pipelineReceipt"]]:
        digest = entry["sha256"]
        require(len(digest) == 64 and all(c in "0123456789abcdef" for c in digest)
                and entry["url"] == f"objects/{digest}.bin", "Invalid content object identity")
        raw = stage.read(f"preview/content/{entry['url']}")
        require(len(raw) == entry["size"] and hashlib.sha256(raw).hexdigest() == digest,
                "Changed content object")
        (objects / digest).write_bytes(raw)
        entry["url"] = f"objects/{digest}"
    for name, value in (("source-snapshot.json", source), ("game-build.json", build)):
        (content / name).write_bytes(json.dumps(value).encode())
    workspace.mkdir()
    for name, blob in ADAPTER.items():
        raw = stage.read(f"preview/workspace/{name}")
        prefix = f"blob {len(raw)}\0".encode()
        require(hashlib.sha1(prefix + raw).hexdigest() == blob, "Workspace adapter blob mismatch")
        (workspace / name).write_bytes(raw)


def compare(stage, site):
    expected = {name.removeprefix("preview/") for name in stage.namelist()
                if name.startswith("preview/") and not name.endswith("/")}
    actual = {file.relative_to(site).as_posix() for file in site.rglob("*") if file.is_file()}
    require(expected == actual, "Reassembled file set differs")
    for name in sorted(expected):
        require((site / name).read_bytes() == stage.read(f"preview/{name}"),
                f"Reassembled member differs: {name}")
    return len(expected)


def compare_tar(stage, bundle):
    with tarfile.open(bundle) as output:
        expected = {name.removeprefix("preview/") for name in stage.namelist()
                    if name.startswith("preview/") and not name.endswith("/")}
        members = {member.name.removeprefix("site/"): member for member in output
                   if member.isfile()}
        require(expected == set(members), "Reassembled file set differs")
        for name, member in members.items():
            with output.extractfile(member) as produced:
                require(produced.read() == stage.read(f"preview/{name}"),
                        f"Reassembled member differs: {name}")
        return len(expected)


def package(scratch):
    if os.name != "nt":
        result = subprocess.run(["node", "runtime-host/package-app.mjs", "config.json"],
                                cwd=scratch, check=True, capture_output=True, timeout=120)
        return json.loads(result.stdout), None
    with tarfile.open(scratch / "inputs.tar", "w") as archive:
        for path in sorted(scratch.iterdir()):
            if path.name != "inputs.tar":
                archive.add(path, arcname=path.name)
    runner = """
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = mkdtempSync(join(tmpdir(), 'oxce-assemble-'));
function run(command, args) {
  const result = spawnSync(command, args, {cwd: root, stdio: 'inherit'});
  if (result.status !== 0) throw new Error('Isolated assembly command failed: ' + command);
}
try {
  run('tar', ['-xf', resolve('inputs.tar')]);
  run(process.execPath, ['runtime-host/package-app.mjs', 'config.json']);
  run('tar', ['-cf', resolve('site.tar'), 'site']);
} finally {
  rmSync(root, {recursive: true, force: true});
}
"""
    (scratch / "assemble-in-runtime.mjs").write_text(runner, encoding="utf-8")
    result = subprocess.run(["cmd.exe", "/d", "/c", "node", "assemble-in-runtime.mjs"],
                            cwd=scratch, check=True, capture_output=True, timeout=180)
    return json.loads(result.stdout), scratch / "site.tar"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", type=Path)
    parser.add_argument("stock", type=Path)
    parser.add_argument("modlab", type=Path)
    parser.add_argument("runtime_host", type=Path)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("--site", type=Path)
    parser.add_argument("--successor", action="store_true")
    args = parser.parse_args()
    require(sha(args.stage) == STAGE_SHA, "Unexpected retained stage digest")
    with tempfile.TemporaryDirectory(prefix="oxce-assemble-retained-") as directory:
        scratch = Path(directory)
        runtime = scratch / "runtime-host"
        runtime.mkdir()
        for name in ("package-app.mjs", "sw.js", "index.html", "app.mjs", "styles.css",
                     "icon.svg", "manifest.webmanifest", "runtime-host.mjs", "studio-launch-contract.mjs"):
            shutil.copyfile(args.runtime_host / name, runtime / name)
        with zipfile.ZipFile(args.stage) as stage:
            require(len(stage.namelist()) == len(set(stage.namelist())), "Duplicate retained stage path")
            for archive, variant in ((args.stock, "stock"), (args.modlab, "modlab")):
                extract_engine(archive, variant, scratch / f"engine-{variant}")
            recover_content(stage, scratch / "content", scratch / "workspace")
            config = {
                "contentDirectory": "content",
                "workspaceAdapterDirectory": "workspace",
                "engineDirectories": ["engine-stock", "engine-modlab"],
                "outputDirectory": "site",
                "allowDiagnostic": True,
            }
            (scratch / "config.json").write_text(json.dumps(config), encoding="utf-8")
            packaging, tar_site = package(scratch)
            if args.successor:
                require(tar_site is None, "Successor comparison requires the Linux qualification runner")
                comparison = compare_successor(stage, scratch / "site", runtime)
            else:
                count = compare_tar(stage, tar_site) if tar_site else compare(stage, scratch / "site")
                comparison = {"workshopFilesByteIdentical": count}
            if args.site:
                require(tar_site is None, "Site export is supported on the qualification runner")
                shutil.copytree(scratch / "site", args.site)
            receipt = {
                "scope": ("corrected workshop with exact retained game and engine inputs" if args.successor
                          else "exact retained content reassembly using proposed engine envelopes"),
                "status": "PASS",
                "stageSha256": STAGE_SHA,
                "gameCommit": GAME_COMMIT,
                "gameArchiveSha256": BUILD_SHA,
                "sourceGate": "BLOCKED",
                **comparison,
                "packaging": packaging,
                "freshGameRebuild": "NOT_RUN",
                "hostedBrowser": "NOT_RUN",
                "deployment": "NOT_DEPLOYED",
            }
    with args.receipt.open("x", encoding="utf-8", newline="\n") as output:
        json.dump(receipt, output, indent=2)
        output.write("\n")
    print(json.dumps(receipt, indent=2))


if __name__ == "__main__":
    main()
