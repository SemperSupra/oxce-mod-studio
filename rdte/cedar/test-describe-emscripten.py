#!/usr/bin/env python3
"""Exercise the descriptor against actual retained engines and hostile boundaries.

Usage: python3 test-describe-emscripten.py DIRECTORY_WITH_STOCK_AND_MODLAB
The actual artifacts are mandatory; absent evidence never becomes a skipped test.
Synthetic Wasm cases test only structural parsing, not an engine or feature probe.
"""
import argparse
from contextlib import contextmanager
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("describe-emscripten.py")
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("describe_emscripten", SCRIPT)
descriptor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(descriptor)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("engine_directory", type=Path)
args = parser.parse_args()
ENGINES = args.engine_directory.resolve(strict=True)
for variant in ("stock", "modlab"):
    for name in ("source-manifest.json", "openxcom.mjs", "openxcom.wasm"):
        if not (ENGINES / variant / name).is_file():
            parser.error("Required actual artifact is missing: " + str(ENGINES / variant / name))


@contextmanager
def engine_copy(variant="stock"):
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        for name in ("source-manifest.json", "openxcom.mjs", "openxcom.wasm"):
            shutil.copyfile(ENGINES / variant / name, root / name)
        yield root


def uint(value):
    result = []
    while value >= 128:
        result.append((value & 127) | 128)
        value >>= 7
    return bytes(result + [value])


def section(kind, data):
    return bytes([kind]) + uint(len(data)) + data


HEADER = b"\x00asm\x01\x00\x00\x00"
MEMORY = section(5, b"\x01\x01" + uint(4096) + uint(4096))


class DescriptorTests(unittest.TestCase):
    def test_actual_stock_and_modlab(self):
        for variant in ("stock", "modlab"):
            with self.subTest(variant=variant):
                root = ENGINES / variant
                before = (root / "source-manifest.json").read_bytes()
                result = descriptor.describe(root)
                self.assertEqual(result["producer"]["variant"], variant)
                self.assertFalse(result["derivation"]["artifactRebuilt"])
                self.assertEqual(result["derivation"]["producerManifestSha256"], descriptor.digest(before))
                self.assertEqual(result["observed"]["memory"], {
                    "imported": False, "addressBits": 32, "shared": False,
                    "initialPages": 4096, "maximumPages": 4096})
                self.assertEqual(result["observed"]["featureInventory"], "unknown")
                self.assertEqual(result["beforeImport"], ["validate-exact-wasm-bytes"])
                self.assertIn("oxce.es-factory.prepared-files.v1", result["prerequisites"])
                self.assertEqual(before, (root / "source-manifest.json").read_bytes())
                for role in ("factory", "wasm"):
                    output = result["outputs"][role]
                    self.assertEqual(output["sha256"], descriptor.digest((root / output["path"]).read_bytes()))

    def test_cli_and_help(self):
        command = [sys.executable, str(SCRIPT)]
        result = subprocess.run(command + [str(ENGINES / "stock")], check=True, capture_output=True, text=True)
        self.assertEqual(json.loads(result.stdout), descriptor.describe(ENGINES / "stock"))
        result = subprocess.run(command + ["--help"], check=True, capture_output=True, text=True)
        self.assertIn("engine_directory", result.stdout)

    def test_raw_producer_manifest_name(self):
        with engine_copy() as root:
            (root / "source-manifest.json").rename(root / "runtime-engine.json")
            self.assertEqual(descriptor.describe(root)["producer"]["variant"], "stock")

    def test_ambiguous_producer_manifests(self):
        with engine_copy() as root:
            shutil.copyfile(root / "source-manifest.json", root / "runtime-engine.json")
            with self.assertRaisesRegex(ValueError, "exactly one"):
                descriptor.describe(root)

    def test_unknown_recipe_version_interface_and_companions(self):
        changes = [
            lambda m: m["platformBuild"].update(emscripten="7.0.1"),
            lambda m: m["platformBuild"].update(commit="0" * 40),
            lambda m: m.update(exports=["FS", "callMain"]),
            lambda m: m["files"].append({"path": "openxcom.worker.js", "size": 1, "sha256": "0" * 64}),
            lambda m: m.update(resourceTreeSha256="0" * 64),
        ]
        with engine_copy() as root:
            original = (root / "source-manifest.json").read_bytes()
            for change in changes:
                with self.subTest(change=changes.index(change)):
                    manifest = json.loads(original)
                    change(manifest)
                    (root / "source-manifest.json").write_text(json.dumps(manifest))
                    with self.assertRaisesRegex(ValueError, "outside the two audited artifacts"):
                        descriptor.describe(root)

    def test_corrupted_executable_and_cross_variant_pairing(self):
        for name in ("openxcom.mjs", "openxcom.wasm"):
            with self.subTest(file=name), engine_copy() as root:
                data = bytearray((root / name).read_bytes())
                data[-1] ^= 1
                (root / name).write_bytes(data)
                with self.assertRaisesRegex(ValueError, "Executable output differs"):
                    descriptor.describe(root)
        with engine_copy() as root:
            shutil.copyfile(ENGINES / "modlab/openxcom.wasm", root / "openxcom.wasm")
            with self.assertRaisesRegex(ValueError, "Executable output differs"):
                descriptor.describe(root)

    def test_symlink_output(self):
        with engine_copy() as root:
            (root / "openxcom.wasm").unlink()
            (root / "openxcom.wasm").symlink_to(ENGINES / "stock/openxcom.wasm")
            with self.assertRaisesRegex(ValueError, "regular in-directory file"):
                descriptor.describe(root)

    def test_duplicate_json_keys(self):
        with engine_copy() as root:
            raw = (root / "source-manifest.json").read_text()
            (root / "source-manifest.json").write_text(raw.replace('"schema": 1,', '"schema": 1, "schema": 1,', 1))
            with self.assertRaisesRegex(ValueError, "Duplicate JSON key"):
                descriptor.describe(root)

    def test_structural_memory_parser_is_not_feature_validation(self):
        result = descriptor.inspect_wasm(HEADER + MEMORY)
        self.assertEqual(result["memory"]["initialPages"], 4096)
        self.assertEqual(result["featureInventory"], "unknown")
        # Arbitrary code is opaque here. Browser WebAssembly.validate is mandatory.
        self.assertEqual(descriptor.inspect_wasm(HEADER + MEMORY + section(10, b"opaque")), result)

    def test_unsupported_memory_models(self):
        for flags, initial, maximum in [(0, 4096, 4096), (3, 4096, 4096), (5, 4096, 4096),
                                       (1, 2048, 4096), (1, 4096, 8192)]:
            with self.subTest(flags=flags, initial=initial, maximum=maximum):
                data = HEADER + section(5, b"\x01" + uint(flags) + uint(initial) + uint(maximum))
                with self.assertRaises(ValueError):
                    descriptor.inspect_wasm(data)

    def test_imported_memory_dynamic_linking_and_feature_sections(self):
        imported = section(2, b"\x01\x03env\x06memory\x02\x01" + uint(4096) + uint(4096))
        for suffix in (imported, section(0, b"\x08dylink.0"), section(0, b"\x0ftarget_features")):
            with self.subTest(suffix=suffix), self.assertRaises(ValueError):
                descriptor.inspect_wasm(HEADER + suffix + MEMORY)

    def test_truncation_duplicate_sections_and_bad_lengths(self):
        cases = [b"", HEADER, HEADER + MEMORY[:-1], HEADER + MEMORY + MEMORY,
                 HEADER + b"\x05\x80\x80\x80\x80\x10", HEADER + b"\x05\x7f\x01"]
        for data in cases:
            with self.subTest(length=len(data)), self.assertRaises(ValueError):
                descriptor.inspect_wasm(data)


unittest.main(argv=[sys.argv[0]], verbosity=2)
