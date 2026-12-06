#!/usr/bin/env python3
"""Describe the two audited OXCE artifacts without rebuilding or relabeling them.

This is an exact-artifact migration, not a general Emscripten feature detector.
The source manifest stays unchanged. Its pinned identity carries the reviewed
recipe provenance; actual factory/Wasm bytes are rehashed and memory is parsed.
The browser must validate the exact verified Wasm bytes before factory import.
"""
import argparse
import hashlib
import json
from pathlib import Path


RECIPE = "6af5a0122602d2ed2816d5b5c05a5111494977a2"
UPSTREAM = "668880bb756852f0734cfe92e438e400080a2f4d"
EMSCRIPTEN_SOURCE = "b7dc6e5747465580df5984e723b9d1f10d8e804b"
MANIFESTS = {
    "stock": "802b6d685e4802ab6ee5f5b3dc32db011b5d050cc1286247b222b49452ab64a7",
    "modlab": "bf080c8286b1357507beae3a735390d47e3ba9960ad45f2f59db966fb1bf2fc3",
}
JS_EXPORTS = ["FS", "callMain", "ENV"]
INCOMING = ["canvas", "wasmBinary", "locateFile", "noInitialRun", "print",
            "printErr", "preRun", "onExit", "onAbort"]
COMPLETION = "onExit or onAbort; initial Asyncify callMain return is not completion"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def object_without_duplicates(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate JSON key: " + key)
        result[key] = value
    return result


def safe_path(value):
    require(isinstance(value, str) and value and
            not any(c in value for c in "\\%?#:") and
            not any(ord(c) < 32 or ord(c) == 127 for c in value) and
            all(p and p not in (".", "..") for p in value.split("/")),
            "Invalid producer output path")
    return value


def read_file(root, name, limit):
    path = root / safe_path(name)
    require(path.resolve(strict=True) == path and path.is_file(),
            "Output is not a regular in-directory file: " + name)
    require(path.stat().st_size <= limit, "Output exceeds supported size: " + name)
    return path.read_bytes()


class Reader:
    """Bounded structural reader; deliberately does not validate instructions."""
    def __init__(self, data):
        self.data, self.at = data, 0

    def take(self, size):
        require(size >= 0 and self.at + size <= len(self.data), "Truncated Wasm section")
        result = self.data[self.at:self.at + size]
        self.at += size
        return result

    def byte(self):
        return self.take(1)[0]

    def uint(self):
        result = 0
        for i in range(5):
            byte = self.byte()
            require(i < 4 or byte < 16, "Wasm integer exceeds uint32")
            result |= (byte & 127) << (7 * i)
            if not byte & 128:
                return result
        raise ValueError("Invalid Wasm integer")

    def name(self):
        return self.take(self.uint()).decode("utf-8", errors="strict")

    def finished(self):
        require(self.at == len(self.data), "Unexpected bytes in inspected Wasm section")


def inspect_wasm(data):
    """Inspect the admitted memory model, without claiming complete validation."""
    reader = Reader(data)
    require(reader.take(8) == b"\x00asm\x01\x00\x00\x00", "Unsupported Wasm header")
    seen, memory, target_features = set(), None, False
    while reader.at < len(data):
        section_id = reader.byte()
        require(section_id <= 13, "Unsupported Wasm section")
        section = Reader(reader.take(reader.uint()))
        if section_id:
            require(section_id not in seen, "Duplicate Wasm section")
            seen.add(section_id)
        if section_id == 0:
            name = section.name()
            require(name not in ("dylink", "dylink.0"), "Dynamic linking is not admitted")
            target_features |= name == "target_features"
        elif section_id == 2:
            for _ in range(section.uint()):
                module, name, kind = section.name(), section.name(), section.byte()
                require(kind == 0, "Only the audited function imports are admitted")
                require(module in ("env", "wasi_snapshot_preview1") and name,
                        "Unreviewed Wasm import module")
                section.uint()  # function type index, not an instruction-feature claim
            section.finished()
        elif section_id == 5:
            require(section.uint() == 1, "Exactly one defined memory is required")
            flags = section.uint()
            require(flags == 1, "Only unshared wasm32 memory with a maximum is admitted")
            initial, maximum = section.uint(), section.uint()
            require(initial == maximum == 4096, "Memory differs from the audited 256 MiB artifact")
            memory = {"imported": False, "addressBits": 32, "shared": False,
                      "initialPages": initial, "maximumPages": maximum}
            section.finished()
    require(memory is not None, "Missing defined Wasm memory")
    require(not target_features, "Feature metadata differs from the audited artifact")
    return {"memory": memory, "featureInventory": "unknown", "targetFeaturesSection": False}


def describe(directory):
    root = Path(directory).resolve(strict=True)
    require(root.is_dir(), "An engine directory is required")
    names = [name for name in ("source-manifest.json", "runtime-engine.json")
             if (root / name).exists()]
    require(len(names) == 1, "Require exactly one unchanged producer source manifest")
    raw = read_file(root, names[0], 2 * 1024 * 1024)
    manifest = json.loads(raw, object_pairs_hook=object_without_duplicates)
    require(isinstance(manifest, dict), "Producer manifest must be an object")
    variant = manifest.get("variant")
    require(variant in MANIFESTS and digest(raw) == MANIFESTS[variant],
            "Producer manifest is outside the two audited artifacts")
    require(manifest.get("schema") == 1 and manifest.get("version") == "8.6.5" and
            manifest.get("upstream") == {"repository": "MeridianOXC/OpenXcom", "commit": UPSTREAM},
            "Unsupported engine producer identity")
    require(manifest.get("platformBuild") == {
        "commit": RECIPE, "adapter": "sdl12-static-native-sdl2-asyncify-charconv",
        "emscripten": "4.0.10", "gameplayChanges": False}, "Unsupported Emscripten recipe")
    require(manifest.get("exports") == JS_EXPORTS and manifest.get("lifecycle") == {
        "noInitialRun": True, "exitRuntime": True, "completion": COMPLETION},
        "Unsupported JS runtime interface")
    require(manifest.get("factory") == "openxcom.mjs" and manifest.get("wasm") == "openxcom.wasm",
            "Unsupported executable output names")
    files = manifest.get("files")
    require(isinstance(files, list) and 0 < len(files) <= 16384, "Invalid output inventory")
    inventory = {}
    for file in files:
        name = safe_path(file["path"])
        require(name not in inventory and type(file.get("size")) is int and file["size"] >= 0,
                "Invalid or duplicate producer output")
        require(name.startswith(("data/", "licenses/")) or name in
                ("openxcom.mjs", "openxcom.wasm", "corresponding-source.tar.gz", "modlab-overlay.json"),
                "Unqualified executable companion or data loader")
        inventory[name] = file
    resources = [[name, file["sha256"]] for name, file in sorted(inventory.items()) if name.startswith("data/")]
    resource_digest = digest(json.dumps(resources, separators=(",", ":"), ensure_ascii=False).encode())
    require(manifest.get("resourceTreeAlgorithm") == "sha256-json-sorted-posix-path-and-sha256-pairs" and
            resource_digest == manifest.get("resourceTreeSha256"), "Producer resource inventory differs")
    outputs = {}
    for role in ("factory", "wasm"):
        name = manifest[role]
        file = inventory[name]
        data = read_file(root, name, 25 * 1024 * 1024)
        require(len(data) == file["size"] and digest(data) == file["sha256"] == manifest[role + "Sha256"],
                "Executable output differs from producer identity: " + name)
        outputs[role] = dict(file)
        if role == "wasm":
            observed = inspect_wasm(data)
    outputs.update(companions=[], resourceTreeSha256=resource_digest)
    return {
        "schema": "oxce-emscripten/v1",
        "derivation": {"method": "audited-existing-artifact/v1", "producerManifestSha256": digest(raw),
                       "recipeCommit": RECIPE, "artifactRebuilt": False},
        "producer": {"platformBuildCommit": RECIPE, "upstreamCommit": UPSTREAM, "variant": variant},
        "toolchain": {"name": "emscripten", "version": "4.0.10", "sourceCommit": EMSCRIPTEN_SOURCE},
        "interface": {"factory": "async-es-module-factory", "filesystem": "prepared-files",
                      "incoming": list(INCOMING), "jsExports": list(JS_EXPORTS),
                      "lifecycle": {"noInitialRun": True, "exitRuntime": True, "completion": "onExit-or-onAbort"}},
        "settings": {"evidence": "audited-recipe", "optimization": "O2", "lto": False,
                     "assertions": True, "asyncify": True, "memoryGrowth": False,
                     "pthreads": False, "simd": "not-inferred", "mainModule": False,
                     "sideModule": False, "splitModule": False},
        "observed": observed, "outputs": outputs,
        "prerequisites": ["browser", "wasm", "oxce.es-factory.prepared-files.v1"],
        "beforeImport": ["validate-exact-wasm-bytes"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine_directory", help="Verified engine directory containing the unchanged producer manifest and executable files")
    args = parser.parse_args()
    try:
        print(json.dumps(describe(args.engine_directory), indent=2))
    except (ValueError, KeyError, TypeError, OSError) as error:
        parser.exit(1, "Emscripten descriptor rejected: " + str(error) + "\n")


if __name__ == "__main__":
    main()
