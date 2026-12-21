#!/usr/bin/env python3
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("promotion", Path(__file__).with_name("verify-preview-promotion.py"))
promotion = importlib.util.module_from_spec(spec)
spec.loader.exec_module(promotion)


class PromotionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.stage = root / "stage"
        (self.stage / "preview").mkdir(parents=True)
        (self.stage / "preview-inventory.json").write_text("{}")
        (self.stage / "preview/release.json").write_text("{}")
        self.commit = "a" * 40
        self.receipt = root / "receipt.json"
        self.data = {
            "format": "oxce-mod-studio/source-build-receipt/v1",
            "deployment": "NOT_DEPLOYED",
            "inputs": {"game": {"repository": "SemperSupra/oxce-mod-studio", "commit": self.commit}},
            "stage": {"inventorySha256": promotion.digest(self.stage / "preview-inventory.json"),
                      "releaseSha256": promotion.digest(self.stage / "preview/release.json")},
        }
        self.write()

    def write(self):
        self.receipt.write_text(json.dumps(self.data))

    def test_valid(self):
        self.assertEqual(promotion.verify(self.stage, self.receipt, self.commit), self.data["stage"]["inventorySha256"])

    def test_wrong_commit(self):
        with self.assertRaises(ValueError):
            promotion.verify(self.stage, self.receipt, "b" * 40)

    def test_tampered_stage(self):
        (self.stage / "preview/release.json").write_text("changed")
        with self.assertRaises(ValueError):
            promotion.verify(self.stage, self.receipt, self.commit)

    def test_wrong_repository(self):
        self.data["inputs"]["game"]["repository"] = "other/repo"
        self.write()
        with self.assertRaises(ValueError):
            promotion.verify(self.stage, self.receipt, self.commit)


if __name__ == "__main__":
    unittest.main()
