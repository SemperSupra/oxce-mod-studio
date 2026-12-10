"""Verify the deliberate #145 changes against the exact retained R8 workshop."""

import hashlib
import json

from rehydrate import json_members, require


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def digest(value):
    return hashlib.sha256(value).hexdigest()


def compare_successor(stage, site, runtime):
    def original(name):
        return stage.read(f"preview/{name}")

    def rebuilt(name):
        return (site / name).read_bytes()

    old_release = json_members(original("release.json"))
    new_release = json_members(rebuilt("release.json"))
    old_sources = old_release.pop("sourceDownloads")
    new_sources = new_release.pop("sourceDownloads")
    require(old_release == new_release, "Release metadata changed outside source downloads")
    require(len(old_sources) == len(new_sources) == 2, "Expected two corresponding-source archives")
    renames = {}
    source_manifests = set()
    for variant, old, new in zip(("stock", "modlab"), old_sources, new_sources, strict=True):
        old_path = f"engines/{variant}/corresponding-source.tar.gz"
        new_name = f"oxce-{variant}-corresponding-source.tar.gz"
        new_path = f"engines/{variant}/{new_name}"
        old_manifest = f"{old_path}.download.json"
        new_manifest = f"{new_path}.download.json"
        require(json_members(original(old_manifest)) == old, "Original source descriptor mismatch")
        require(json_members(rebuilt(new_manifest)) == new, "New source descriptor mismatch")
        normalized = {**old, "name": new_name, "parts": []}
        total_size = 0
        combined = hashlib.sha256()
        for index, part in enumerate(old["parts"]):
            old_part = f"{old_path}.parts/{index:04d}.bin"
            new_part = f"{new_path}.parts/{index:04d}.bin"
            require(part["url"] == old_part and part["offline"] is False, "Unexpected source part record")
            raw = rebuilt(new_part)
            require(len(raw) == part["size"] and digest(raw) == part["sha256"],
                    f"Corresponding source part changed: {new_part}")
            total_size += len(raw)
            combined.update(raw)
            renames[old_part] = new_part
            normalized["parts"].append({**part, "url": new_part})
        require(normalized == new and total_size == old["size"] and combined.hexdigest() == old["sha256"],
                f"Corresponding source identity changed: {variant}")
        renames[old_manifest] = new_manifest
        source_manifests.add(new_manifest)

    old_paths = {name.removeprefix("preview/") for name in stage.namelist()
                 if name.startswith("preview/") and not name.endswith("/")}
    new_paths = {path.relative_to(site).as_posix() for path in site.rglob("*") if path.is_file()}
    require(new_paths == {renames.get(path, path) for path in old_paths}, "Unexpected staged file set")
    mutable = {"app.mjs", "sw.js", "release.json", "precache.json"} | source_manifests
    identical = 0
    for old_path in sorted(old_paths):
        new_path = renames.get(old_path, old_path)
        if new_path not in mutable:
            require(original(old_path) == rebuilt(new_path), f"Unexpected member change: {new_path}")
            identical += 1

    old_cache = json_members(original("precache.json"))
    new_cache = json_members(rebuilt("precache.json"))
    require(old_cache["format"] == new_cache["format"] == "oxce-workshop/precache/v1",
            "Unexpected precache format")
    offline = {renames.get(entry["url"], entry["url"]): entry["offline"]
               for entry in old_cache["files"]}
    cache_entries = new_cache["files"]
    require({entry["url"] for entry in cache_entries} == set(offline) ==
            new_paths - {"sw.js", "precache.json"} and len(cache_entries) == len(offline),
            "Unexpected precache membership")
    for entry in cache_entries:
        name = entry["url"]
        raw = rebuilt(name)
        require(entry == {"url": name, "sha256": digest(raw), "size": len(raw), "offline": offline[name]},
                f"Precache record changed or does not bind: {name}")
    release_id = digest(json_bytes(cache_entries))
    require(new_cache["release"] == release_id != old_cache["release"], "Unexpected successor release ID")
    worker = (runtime / "sw.js").read_bytes()
    require(worker.count(b"__RELEASE_ID__") == 1, "Invalid worker release placeholder")
    require(rebuilt("sw.js") == worker.replace(b"__RELEASE_ID__", release_id.encode()),
            "Worker differs from the checked-out successor source")
    require(rebuilt("app.mjs") == (runtime / "app.mjs").read_bytes(),
            "Application differs from the checked-out successor source")
    return {
        "unchangedBytes": identical,
        "reviewedRenames": len(renames),
        "reviewedContentChanges": sorted(mutable),
        "releaseId": release_id,
    }
