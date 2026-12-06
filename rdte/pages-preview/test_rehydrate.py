import hashlib
import json
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch
import warnings
import zipfile

import rehydrate as tool


def spec(path, raw):
    return {"path": path, "size": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}


def entry(path, mode):
    info = zipfile.ZipInfo(path)
    info.create_system = 3
    info.external_attr = mode << 16
    return info


class FixtureTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.directory = Path(scratch.name)

    def archive(self, entries, *, inventory=None):
        path = self.directory / "fixture.zip"
        with warnings.catch_warnings(), zipfile.ZipFile(path, "w") as archive:
            warnings.simplefilter("ignore", UserWarning)
            for name, raw, mode in entries:
                archive.writestr(entry(name, mode), raw)
            if inventory is not None:
                archive.writestr(entry(tool.INVENTORY, stat.S_IFREG | 0o644), json.dumps(inventory))
        return path

    def verify(self, entries, specs=None, result="NOT_DEPLOYED"):
        entries = [(*item, stat.S_IFREG | 0o644) if len(item) == 2 else item for item in entries]
        inventory = {"scope": "CLEAN_STATIC_WORKSHOP_STAGE", "deployment": result,
                     "files": [spec(name, raw) for name, raw, _ in entries] if specs is None else specs}
        with zipfile.ZipFile(self.archive(entries, inventory=inventory)) as archive:
            return tool.verify_stage(archive)

    def test_exact_inventory(self):
        self.assertEqual(self.verify([("preview/main.js", b"fixture")])["members"], 2)

    def test_inventory_mismatch(self):
        with self.assertRaisesRegex(ValueError, "membership mismatch"):
            self.verify([("preview/main.js", b"fixture")], [])

    def test_stage_bytes_changed(self):
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            self.verify([("preview/main.js", b"fixture")], [spec("preview/main.js", b"changed")])

    def test_stage_member_wrong_size(self):
        with self.assertRaisesRegex(ValueError, "size mismatch"):
            self.verify([("preview/main.js", b"fixture")], [spec("preview/main.js", b"x")])

    def test_deployment_scope_refused(self):
        with self.assertRaisesRegex(ValueError, "stage scope"):
            self.verify([("preview/main.js", b"fixture")], result="DEPLOYED")

    def test_symlink_refused(self):
        with self.assertRaisesRegex(ValueError, "Non-regular"):
            self.verify([("preview/shortcut", b"outside", stat.S_IFLNK | 0o777)])

    def test_duplicate_path_refused(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.verify([("preview/x", b"a"), ("preview/x", b"b")])

    def test_case_and_unicode_aliases_refused(self):
        for names in (("Preview/a", "preview/b"), ("preview/caf\xe9", "preview/cafe\u0301")):
            with self.subTest(names=names), self.assertRaisesRegex(ValueError, "path alias"):
                self.verify([(name, b"fixture") for name in names])

    def test_parent_file_alias_refused(self):
        with self.assertRaisesRegex(ValueError, "file and parent"):
            self.verify([("preview/x", b"a"), ("preview/x/y", b"b")])

    def test_unsafe_paths_refused(self):
        for name in ("../outside", "preview/.git/config", "preview/.env.local",
                     "preview/AUX.txt", "preview/alias. ", "/outside"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "Unsafe"):
                self.verify([(name, b"x")])

    def test_declared_expansion_limits(self):
        with patch.object(tool, "MAX_ARCHIVE", 3), self.assertRaisesRegex(ValueError, "expanded size"):
            self.verify([("preview/file", b"long")])
        with patch.object(tool, "MAX_MEMBER", 3), self.assertRaisesRegex(ValueError, "member size"):
            self.verify([("preview/file", b"long")])

    def test_wrong_stage_pin_refused_before_writing(self):
        path = self.archive([("preview/file", b"wrong", stat.S_IFREG | 0o644)])
        with self.assertRaisesRegex(ValueError, "stage pin mismatch"):
            tool.main(path, self.directory)
        self.assertEqual(list(self.directory.iterdir()), [path])

    def build(self, *, change=None):
        files = {"factory.js": b"export default 0;", "engine.wasm": b"\0asm\x01\0\0\0",
                 tool.SOURCE: b"original-source-tar", **{name: b"notice" for name in tool.NOTICES}}
        manifest = {"variant": "stock", "factory": "factory.js", "wasm": "engine.wasm",
                    "factorySha256": spec("unused", files["factory.js"])["sha256"],
                    "wasmSha256": spec("unused", files["engine.wasm"])["sha256"],
                    "files": [spec(name, raw) for name, raw in files.items()], "platformBuild": {}}
        parts = [b"original-", b"source-tar"]
        if change:
            change(manifest, files, parts)
        raw = json.dumps(manifest).encode()
        prefix = "preview/engines/stock/"
        stage = {"source-manifest.json": raw, **{name: data for name, data in files.items()
                                                 if name != tool.SOURCE}}
        control = {"name": tool.SOURCE, "parts": []}
        for index, part in enumerate(parts):
            name = tool.SOURCE + f".parts/{index}"
            stage[name] = part
            control["parts"].append({"url": "engines/stock/" + name, **spec(name, part)})
        stage[tool.SOURCE + ".download.json"] = json.dumps(control).encode()
        entries = [(prefix + name, data, stat.S_IFREG | 0o644) for name, data in stage.items()]
        out = self.directory / "proposed.zip"
        pins = {"stock": {"manifest_sha256": hashlib.sha256(raw).hexdigest()}}
        with patch.object(tool, "PINS", pins), patch.object(tool, "MANIFEST_COUNTS",
               {"stock": len(manifest["files"])}), zipfile.ZipFile(self.archive(entries)) as archive:
            return tool.build(archive, "stock", out)

    def test_rehydrated_factory_wasm_notices_and_source(self):
        result = self.build()
        self.assertEqual(result["manifest_entries"], 8)
        self.assertEqual(result["corresponding_source"], {k: v for k, v in
                         spec(tool.SOURCE, b"original-source-tar").items() if k != "path"})

    def test_factory_identity_disagreement_refused(self):
        with self.assertRaisesRegex(ValueError, "factory identity"):
            self.build(change=lambda manifest, *_: manifest.update(factorySha256="a" * 64))

    def test_missing_notice_refused(self):
        with self.assertRaisesRegex(ValueError, "notices missing"):
            self.build(change=lambda manifest, *_: manifest.update(
                files=[item for item in manifest["files"] if item["path"] != "licenses/gfx.txt"]))

    def test_corrupted_source_reassembly_refused(self):
        with self.assertRaisesRegex(ValueError, "Rehydration mismatch"):
            self.build(change=lambda manifest, files, parts: parts.__setitem__(1, b"alterd-tar"))

    def test_bad_wasm_header_refused_even_when_hash_matches(self):
        def mutate(manifest, files, parts):
            files["engine.wasm"] = b"bad-wasm"
            replacement = spec("engine.wasm", files["engine.wasm"])
            manifest["wasmSha256"] = replacement["sha256"]
            manifest["files"] = [replacement if entry["path"] == "engine.wasm" else entry
                                 for entry in manifest["files"]]
        with self.assertRaisesRegex(ValueError, "WASM header"):
            self.build(change=mutate)


if __name__ == "__main__":
    unittest.main()
