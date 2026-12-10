#!/usr/bin/env python3
"""Verify and unpack the exact browser-qualified public preview stage."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import stat
from zipfile import ZipFile

STAGE_SHA256 = "d35ee4c28c4ac3e9d4e3dc20c0cd1f5a6bc103419e7319954151954c6ec2dd45"
INVENTORY_SHA256 = "4ce1505212d50fbbe463e2ccc36a8a81e85ebffb2ff874317c72313885a79655"
RELEASE = "eb36634997d1c467968b85a2c067afc729577a7e5eec8dc343f9572e30dfb5f2"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def ordinary_path(name):
    path = PurePosixPath(name)
    require(path.parts and path.as_posix() == name and not path.is_absolute()
            and ".." not in path.parts and "\\" not in name and ":" not in name,
            f"Stage path is not a contained relative file: {name!r}")
    return path


def prepare(archive_path, destination, readback):
    with archive_path.open("rb") as source:
        require(hashlib.file_digest(source, "sha256").hexdigest() == STAGE_SHA256,
                "Archive differs from the accepted R8 stage")
    with ZipFile(archive_path) as archive:
        inventory_bytes = archive.read("preview-inventory.json")
        require(hashlib.sha256(inventory_bytes).hexdigest() == INVENTORY_SHA256,
                "Preview inventory digest differs")
        inventory = json.loads(inventory_bytes)
        require(inventory["scope"] == "CLEAN_STATIC_WORKSHOP_STAGE"
                and inventory["deployment"] == "NOT_DEPLOYED", "Unexpected stage scope")
        entries = inventory["files"]
        require(len(entries) == 1887, "Unexpected staged file count")
        records = {entry["path"]: entry for entry in entries}
        names = archive.namelist()
        require(len(names) == len(set(names)) == len(entries) + 1
                and set(names) == set(records) | {"preview-inventory.json"},
                "Preview inventory does not match the ZIP members")
        destination.mkdir()
        for item in archive.infolist():
            path = ordinary_path(item.filename)
            require(not item.is_dir() and stat.S_ISREG(item.external_attr >> 16),
                    f"Unexpected member mode: {item.filename}")
            if item.filename != "preview-inventory.json":
                record = records[item.filename]
                require(item.file_size == record["size"], f"Wrong staged size: {item.filename}")
                with archive.open(item) as source:
                    require(hashlib.file_digest(source, "sha256").hexdigest() == record["sha256"],
                            f"Wrong staged digest: {item.filename}")
            target = destination.joinpath(*path.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as source, target.open("xb") as output:
                shutil.copyfileobj(source, output)

    release = json.loads((destination / "preview/release.json").read_bytes())
    precache = json.loads((destination / "preview/precache.json").read_bytes())
    require(precache["release"] == RELEASE and release["qualification"]["sourceGate"] == "BLOCKED",
            "The verified stage must retain its strategic scope")
    probes = [
        ("", "index.html", "text/html"),
        ("preview/", "preview/index.html", "text/html"),
        ("preview/release.json", "preview/release.json", "application/json"),
        ("preview/precache.json", "preview/precache.json", "application/json"),
        ("preview/sw.js", "preview/sw.js", "javascript"),
    ]
    for engine in release["engines"]:
        entry = json.loads((destination / "preview" / ordinary_path(engine["manifest"]["url"])).read_bytes())
        path = f'preview/engines/{engine["id"]}/{entry["wasm"]["url"]}'
        probes.append((path, path, "application/wasm"))
    for source in release["sourceDownloads"]:
        path = f'preview/{source["parts"][0]["url"].split(".parts/")[0]}.download.json'
        probes.append((path, path, "application/json"))
    plan = [{"url": url, "size": records[path]["size"],
             "sha256": records[path]["sha256"], "type": mime}
            for url, path, mime in probes]
    with readback.open("x", encoding="utf-8") as output:
        json.dump({"release": RELEASE, "probes": plan}, output, indent=2)
        output.write("\n")
    print(json.dumps({"release": RELEASE, "verified_files": len(entries),
                      "archive_sha256": STAGE_SHA256, "inventory_sha256": INVENTORY_SHA256}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("readback", type=Path)
    args = parser.parse_args()
    prepare(args.archive, args.destination, args.readback)
