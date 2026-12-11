import hashlib
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

import assemble


class ArchiveInputTest(unittest.TestCase):
    def setUp(self):
        self.payload = b"fixture"
        self.digest = hashlib.sha256(self.payload).hexdigest()
        self.provider = SimpleNamespace(REPO="example/project", get=Mock(return_value=self.payload))

    def test_expired_input_names_variant_and_artifact(self):
        for code in (404, 410):
            with self.subTest(code=code):
                self.provider.get.side_effect = HTTPError("https://example.test", code, "", {}, None)
                with self.assertRaisesRegex(SystemExit, f"stock: pinned Actions artifact 42 unavailable \\(HTTP {code}\\)"):
                    assemble.load_archive(self.provider, "stock", 42, self.digest, None)

    def test_provider_bytes_are_bound_to_the_original_digest(self):
        raw, digest, provenance = assemble.load_archive(self.provider, "stock", 42, self.digest, None)
        self.assertEqual((raw, digest, provenance), (self.payload, self.digest, {"kind": "actions-artifact", "artifact": 42}))
        with self.assertRaisesRegex(ValueError, "outer artifact identity"):
            assemble.load_archive(self.provider, "stock", 42, "wrong", None)

    def test_explicit_recovery_validates_separate_envelope_and_preserves_receipt(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict(assemble.RECOVERED_ARCHIVES, stock=self.digest):
            root = Path(temp)
            archive = root / "stock.zip"
            archive.write_bytes(self.payload)
            raw, digest, provenance = assemble.load_archive(self.provider, "stock", 42, "historical", root)
            self.assertEqual((raw, digest), (self.payload, self.digest))
            self.assertEqual(provenance, {
                "kind": "recovered-local", "historicalArtifact": 42, "historicalArchiveSha256": "historical",
                "retainedSite": assemble.RETAINED_SITE,
            })
            archive.write_bytes(b"tampered")
            with self.assertRaisesRegex(ValueError, "outer artifact identity"):
                assemble.load_archive(self.provider, "stock", 42, "historical", root)
            self.provider.get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
