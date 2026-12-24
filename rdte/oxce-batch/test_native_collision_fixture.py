"""Independent packed-byte geometry checks; never native gameplay receipts."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
import yaml

SPEC = importlib.util.spec_from_file_location('collision', Path(__file__).with_name('native_collision_fixture.py'))
collision = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(collision)


def original_mcd():
    # Existing public atlas terrain.go contract, constructed independently.
    data = bytearray(124)
    for frame in range(8):
        data[62 + frame] = 1
    data[101:105] = bytes([4, 4, 4, 8])
    return bytes(data)


def rules():
    return {
        'armors': [{'type': 'STR_SF_SURVEY_ARMOR', 'loftempsSet': [3]}],
        'soldiers': [{'type': 'STR_SF_SURVEYOR', 'armor': 'STR_SF_SURVEY_ARMOR'}],
        'units': [{'type': 'STR_SF_PROBE', 'armor': 'STR_SF_SURVEY_ARMOR'}],
    }


def occupied(loft, template, x, y):
    # Pinned TileEngine::voxelCheck: (template * 16 + y) uint16,
    # then bit (15 - x). Decode from bytes without generator struct packing.
    offset = template * 32 + y * 2
    row = loft[offset] + 256 * loft[offset + 1]
    return bool(row & (1 << (15 - x)))


class CollisionGeometryTests(unittest.TestCase):
    def setUp(self):
        self.old_mcd = original_mcd()
        self.loft, self.mcd = collision.collision_bytes(bytes(2048), self.old_mcd, rules())

    def test_pinned_baseline_is_original_atlas_and_no_collision(self):
        self.assertEqual(collision.sha256(self.old_mcd), collision.INPUTS[collision.MCD_PATH])
        self.assertFalse(any(occupied(bytes(2048), 3, x, y) for x in range(16) for y in range(16)))

    def test_floor_record_has_only_bottom_two_voxels_at_every_xy(self):
        count = 0
        for z in range(24):
            template = self.mcd[62 + 8 + z // 2]
            for y in range(16):
                for x in range(16):
                    got = occupied(self.loft, template, x, y)
                    self.assertEqual(got, z < 2, (x, y, z))
                    count += got
        self.assertEqual(count, 512)

    def test_original_armor_template_is_centered_eight_by_eight(self):
        hits = [(x, y) for y in range(16) for x in range(16) if occupied(self.loft, 3, x, y)]
        self.assertEqual(hits, [(x, y) for y in range(4, 12) for x in range(4, 12)])
        # Native hostile standHeight=16; engine checks 0 < z <= height.
        self.assertEqual(len(hits) * 16, 1024)

    def test_empty_templates_and_every_unrelated_mcd_byte_preserved(self):
        self.assertEqual(len(self.loft), 2048)
        for n in range(64):
            if n not in (1, 3):
                self.assertEqual(self.loft[n * 32:(n + 1) * 32], bytes(32))
        self.assertEqual([i for i, (a, b) in enumerate(zip(self.old_mcd, self.mcd)) if a != b], [70])
        self.assertEqual(self.mcd[:62], self.old_mcd[:62])

    def test_unit_mapping_drift_and_duplicate_are_rejected(self):
        for mutation in ('loft', 'size', 'soldier', 'hostile', 'duplicate'):
            with self.subTest(mutation=mutation):
                r = rules()
                if mutation == 'loft': r['armors'][0]['loftempsSet'] = [0]
                elif mutation == 'size': r['armors'][0]['size'] = 2
                elif mutation == 'soldier': r['soldiers'][0]['armor'] = 'other'
                elif mutation == 'hostile': r['units'][0]['armor'] = 'other'
                else: r['armors'].append(dict(r['armors'][0]))
                with self.assertRaises(ValueError):
                    collision.collision_bytes(bytes(2048), self.old_mcd, r)

    def test_original_soldier_overlay_defines_positive_standing_and_kneeling_muzzles(self):
        patch = yaml.safe_load(Path(__file__).with_name('soldier-height-overlay.rul').read_bytes())
        self.assertEqual(set(patch), {'soldiers'})
        self.assertEqual(len(patch['soldiers']), 1)
        actor = patch['soldiers'][0]
        self.assertEqual(actor['type'], 'STR_SF_SURVEYOR')
        self.assertEqual(set(actor), {'type', 'standHeight', 'kneelHeight', 'floatHeight'})
        self.assertEqual((actor['standHeight'], actor['kneelHeight'], actor['floatHeight']), (16, 12, 0))
        # Pinned TileEngine::getOriginVoxel adds height+floatHeight and
        # subtracts 4 for gunfire. The original RuleSoldier default 0 gives
        # -4, rejected by voxelCheck before it can trace toward any target.
        self.assertLess(0 - 4, 0)
        for posture in ('standHeight', 'kneelHeight'):
            muzzle_z = actor[posture] + actor['floatHeight'] - 4
            self.assertGreater(muzzle_z, 1)  # above the two-voxel floor
            self.assertLess(muzzle_z, 24)  # inside the current tile level

    def test_mutated_or_already_prepared_baseline_is_rejected(self):
        for loft, mcd in [(self.loft, self.old_mcd), (bytes(2047), self.old_mcd), (bytes(2048), self.mcd)]:
            with self.assertRaises(ValueError):
                collision.collision_bytes(loft, mcd, rules())

    def test_cli_refuses_unpinned_or_symlink_input_without_receipt(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            binary = root / 'openxcom-sf-rdte'
            binary.write_bytes(b'not the pinned binary')
            receipt = root / 'receipt.json'
            with self.assertRaisesRegex(ValueError, 'digest mismatch'):
                collision.prepare(root, receipt)
            self.assertFalse(receipt.exists())
            binary.unlink()
            binary.symlink_to(__file__)
            with self.assertRaisesRegex(ValueError, 'symlink'):
                collision.prepare(root, receipt)
            self.assertFalse(receipt.exists())


if __name__ == '__main__':
    unittest.main()
