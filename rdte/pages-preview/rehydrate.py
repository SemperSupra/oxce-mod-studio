#!/usr/bin/env python3
"""Verify retained #102 stage and prepare proposed replacement envelopes only."""

import argparse
import hashlib
import json
import re
import shutil
import stat
import tempfile
import unicodedata
import zipfile
from pathlib import Path, PurePosixPath

STAGE = {"artifact": 15984942395,
         "sha256": "326d18ec932e50f6e7c9969a4e0aa93a53d212265ddc5f38ca6d3f30592b8c28"}
PINS = {
    "stock": {"artifact": 15938662995,
              "archive_sha256": "111163a5578a2e76308f0515c350083bfec39750fda52669cd900f5a3f0fdf93",
              "manifest_sha256": "802b6d685e4802ab6ee5f5b3dc32db011b5d050cc1286247b222b49452ab64a7"},
    "modlab": {"artifact": 15938904253,
               "archive_sha256": "a4155caf3581084542bf606a88877cef5a6ee9deb7276d2e7c0807d6b7e2bfdd",
               "manifest_sha256": "bf080c8286b1357507beae3a735390d47e3ba9960ad45f2f59db966fb1bf2fc3"},
}
SOURCE = "corresponding-source.tar.gz"
MANIFEST = "runtime-engine.json"
INVENTORY = "preview-inventory.json"
MAX_MEMBER = 128 * 1024**2
MAX_ARCHIVE = 1024**3
MAX_MEMBERS = 4096
DIGEST = re.compile(r"[a-f0-9]{64}")
RESERVED = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)),
            *(f"lpt{i}" for i in range(1, 10))}
NOTICES = {"licenses/OXCE.txt", "licenses/gfx.txt", "licenses/image.txt",
           "licenses/mixer.txt", "licenses/sdl12.txt"}
MANIFEST_COUNTS = {"stock": 856, "modlab": 857}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def valid_path(name):
    path = PurePosixPath(name)
    return bool(path.parts) and not path.is_absolute() and ".." not in path.parts and not (
        "\\" in name or ":" in name or path.as_posix() != name
    ) and all(
        component.rstrip(" .") == component
        and component.split(".", 1)[0].casefold() not in RESERVED
        and component.casefold() not in {".git", ".env"}
        and not component.casefold().startswith(".env.")
        and not any(ord(character) < 32 or ord(character) == 127 for character in component)
        for component in path.parts
    )


def verify_paths(names):
    seen = set()
    prefixes = {}
    for name in names:
        require(valid_path(name), f"Unsafe archive path: {name!r}")
        require(name not in seen, f"Duplicate archive path: {name}")
        seen.add(name)
        parts = name.split("/")
        for end in range(1, len(parts) + 1):
            prefix = "/".join(parts[:end])
            normalized = unicodedata.normalize("NFC", prefix).casefold()
            require(prefixes.setdefault(normalized, prefix) == prefix, f"Archive path alias: {prefix}")
    for name in seen:
        require(not any(parent.as_posix() in seen for parent in PurePosixPath(name).parents),
                f"Archive path is both file and parent: {name}")


def archive_entries(archive):
    infos = archive.infolist()
    require(len(infos) <= MAX_MEMBERS, "Archive entry count exceeds limit")
    require(sum(info.file_size for info in infos) <= MAX_ARCHIVE, "Archive expanded size exceeds limit")
    for info in infos:
        require(info.orig_filename == info.filename and not info.is_dir()
                and stat.S_ISREG(info.external_attr >> 16),
                f"Non-regular or truncated ZIP entry: {info.orig_filename!r}")
        require(info.file_size <= MAX_MEMBER, f"Archive member size exceeds limit: {info.filename}")
    verify_paths(info.filename for info in infos)
    return {info.filename: info for info in infos}


def json_members(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, f"Duplicate JSON key: {key}")
            result[key] = value
        return result
    return json.loads(raw, object_pairs_hook=unique)


def checked_specs(entries):
    verify_paths(entry["path"] for entry in entries)
    for entry in entries:
        require(type(entry["size"]) is int and 0 <= entry["size"] <= MAX_MEMBER
                and DIGEST.fullmatch(entry["sha256"]), f"Invalid member specification: {entry['path']}")
    return {entry["path"]: entry for entry in entries}


def verify_stage(stage):
    members = archive_entries(stage)
    raw_inventory = stage.read(INVENTORY)
    inventory = json_members(raw_inventory)
    require(inventory["scope"] == "CLEAN_STATIC_WORKSHOP_STAGE"
            and inventory["deployment"] == "NOT_DEPLOYED", "Unexpected stage scope")
    specs = checked_specs(inventory["files"])
    require(set(specs) == set(members) - {INVENTORY}, "Stage inventory membership mismatch")
    for name, spec in specs.items():
        require(members[name].file_size == spec["size"], f"Stage member size mismatch: {name}")
        with stage.open(name) as entry:
            require(hashlib.file_digest(entry, "sha256").hexdigest() == spec["sha256"],
                    f"Stage member SHA-256 mismatch: {name}")
    return {"members": len(members), "listed_bytes": sum(spec["size"] for spec in specs.values()),
            "inventory_sha256": hashlib.sha256(raw_inventory).hexdigest(),
            "deployment": inventory["deployment"]}


def check_bytes(raw, spec, label):
    require(len(raw) == spec["size"] and hashlib.sha256(raw).hexdigest() == spec["sha256"],
            f"Size or SHA-256 mismatch: {label}")


def payload(stage, variant, path, spec):
    prefix = f"preview/engines/{variant}/"
    if path == SOURCE:
        control = json_members(stage.read(prefix + SOURCE + ".download.json"))
        require(control["name"] == SOURCE, "Source parts identify a different member")
        verify_paths(entry["url"] for entry in control["parts"])
        require(sum(entry["size"] for entry in control["parts"]) == spec["size"],
                "Source parts total size mismatch")
        for entry in control["parts"]:
            name = "preview/" + entry["url"]
            require(valid_path(name) and name.startswith(prefix + SOURCE + ".parts/"),
                    "Unsafe source part path")
            raw = stage.read(name)
            check_bytes(raw, entry, name)
            yield raw
    else:
        raw = stage.read(prefix + path)
        check_bytes(raw, spec, path)
        yield raw


def build(stage, variant, output):
    raw_manifest = stage.read(f"preview/engines/{variant}/source-manifest.json")
    manifest_hash = hashlib.sha256(raw_manifest).hexdigest()
    require(manifest_hash == PINS[variant]["manifest_sha256"], "Unexpected inner manifest")
    manifest = json_members(raw_manifest)
    require(manifest["variant"] == variant, "Manifest variant mismatch")
    files = checked_specs(manifest["files"])
    require(len(files) == MANIFEST_COUNTS[variant] and SOURCE in files and MANIFEST not in files,
            "Invalid manifest member set")
    for field in ("factory", "wasm"):
        require(manifest[field] in files and files[manifest[field]]["sha256"] == manifest[field + "Sha256"],
                f"Missing or inconsistent {field} identity")
    require(NOTICES <= files.keys(), "Required notices missing")
    files[MANIFEST] = {"size": len(raw_manifest), "sha256": manifest_hash}
    require(all(valid_path(path) for path in files), "Unsafe manifest path")
    with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED) as candidate:
        for name, spec in sorted(files.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            chunks = (raw_manifest,) if name == MANIFEST else payload(stage, variant, name, spec)
            digest = hashlib.sha256()
            size = 0
            with candidate.open(info, "w") as member:
                for chunk in chunks:
                    digest.update(chunk)
                    size += len(chunk)
                    member.write(chunk)
            require(size == spec["size"] and digest.hexdigest() == spec["sha256"],
                    f"Rehydration mismatch: {name}")
    with zipfile.ZipFile(output) as candidate:
        members = archive_entries(candidate)
        require(set(members) == set(files), "New envelope membership mismatch")
        with candidate.open(manifest["wasm"]) as wasm:
            require(wasm.read(8) == b"\0asm\x01\0\0\0", "Unexpected WASM header")
        for name, spec in files.items():
            require(candidate.getinfo(name).file_size == spec["size"], f"New envelope size mismatch: {name}")
            with candidate.open(name) as member:
                require(hashlib.file_digest(member, "sha256").hexdigest() == spec["sha256"],
                        f"New envelope SHA-256 mismatch: {name}")
    return {
        "variant": variant,
        "missing_provider": PINS[variant],
        "proposed_envelope": {"name": output.name,
                              "bytes": output.stat().st_size,
                              "sha256": file_hash(output),
                              "members_verified": len(files)},
        "manifest_entries": len(files) - 1,
        "corresponding_source": {key: files[SOURCE][key] for key in ("size", "sha256")},
        "platform_build": manifest["platformBuild"],
        "factory": {key: files[manifest["factory"]][key] for key in ("size", "sha256")},
        "wasm": {key: files[manifest["wasm"]][key] for key in ("size", "sha256")},
        "notices": {path: files[path]["sha256"] for path in sorted(NOTICES)},
    }


def main(stage_path, output):
    require(file_hash(stage_path) == STAGE["sha256"], "Retained stage pin mismatch")
    names = {variant: f"proposed-engine-{variant}.zip" for variant in PINS}
    require(all(not (output / name).exists() and not (output / name).is_symlink()
                for name in (*names.values(), "receipt.json")),
            "Output already exists")
    rows = []
    with tempfile.TemporaryDirectory(prefix="rehydration-", dir=output) as scratch, zipfile.ZipFile(stage_path) as stage:
        stage_verification = verify_stage(stage)
        for variant, name in names.items():
            first = Path(scratch) / name
            second = Path(scratch) / ("repeat-" + name)
            row = build(stage, variant, first)
            repeat = build(stage, variant, second)
            require(repeat["proposed_envelope"]["sha256"] == row["proposed_envelope"]["sha256"],
                    f"Repeated envelope differs: {variant}")
            require(PINS[variant]["archive_sha256"] != row["proposed_envelope"]["sha256"],
                    f"Unexpected original ZIP identity: {variant}")
            row["consecutive_build_match"] = True
            rows.append(row)
        for name in names.values():
            with (Path(scratch) / name).open("rb") as verified, (output / name).open("xb") as target:
                shutil.copyfileobj(verified, target)
            row = next(row for row in rows if row["proposed_envelope"]["name"] == name)
            require(file_hash(output / name) == row["proposed_envelope"]["sha256"], "Output copy SHA mismatch")
    receipt = {"result": "PROPOSED_REVIEW_ONLY",
               "stage": STAGE,
               "stage_verification": stage_verification,
               "lineage": "Exact inner bytes rehydrated from retained #102 stage. Both new outer ZIPs have new identities.",
               "qualification": "No provider pin substitution, hosted rebuild, runtime, browser or deployment.",
               "variants": rows}
    with (output / "receipt.json").open("x", encoding="utf-8") as target:
        target.write(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps(receipt, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    main(args.stage, args.output)
