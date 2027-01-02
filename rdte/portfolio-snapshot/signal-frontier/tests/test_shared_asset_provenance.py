"""Regression: extracted Go source must remain bound in game provenance."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('qualify', ROOT/'scripts/qualify-signal-frontier-source.py')
qualify = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(qualify)


class SharedSourceTests(unittest.TestCase):
    def test_shared_library_change_reaches_provenance(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d).resolve()
            paths = ['go.mod', 'pkg/oxceasset/pck.go', 'pkg/oxceasset/stock-visual-profiles.json',
                     'cmd/sf-media/main.go',
                     'scripts/qualify-signal-frontier-source.py', 'tools/planet-layout/generate.mjs', 'tools/frontier-archive/generate.py', 'mod/metadata.yml']
            for name in paths:
                p = root/name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(name)
            def inputs():
                return qualify.production_source_inputs(root, ['sf-media'], root/'mod')
            def hashes():
                return {p.relative_to(root).as_posix(): qualify.sha(p.read_bytes()) for p in inputs()}
            original = hashes()
            self.assertEqual(set(original),set(paths))
            shared = root/'pkg/oxceasset/pck.go'
            shared.write_text('changed')
            self.assertNotEqual(original['pkg/oxceasset/pck.go'],hashes()['pkg/oxceasset/pck.go'])
            profile = root/'pkg/oxceasset/stock-visual-profiles.json'
            profile.write_text('changed visual profile')
            self.assertNotEqual(original['pkg/oxceasset/stock-visual-profiles.json'], hashes()['pkg/oxceasset/stock-visual-profiles.json'])
            shared.unlink()
            with self.assertRaisesRegex(RuntimeError,'missing shared generator'):
                inputs()


if __name__ == '__main__':
    unittest.main()
