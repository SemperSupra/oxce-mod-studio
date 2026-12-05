"""Guard the native-reproduced neutral first-month defeat regression.

Pinned stock 668880bb uses defeatScore + 100*difficultyCoefficient unless
the mod supplies monthlyRatingThresholds. This checks the selected source's
opening policy, not full economic balance or actual native progression.
"""
import pathlib
import unittest

import yaml


class StartingMonthPolicyTests(unittest.TestCase):
    def test_neutral_opening_survives_every_selected_difficulty(self):
        root = pathlib.Path(__file__).resolve().parents[1]
        core = yaml.safe_load((root / 'user/mods/signal-frontier/Ruleset/10-core.rul').read_text())
        self.assertIn('defeatScore', core, 'stock default zero ends a neutral first month')
        self.assertIs(type(core['defeatScore']), int)
        for coefficient in range(5):
            with self.subTest(difficulty_coefficient=coefficient):
                threshold = core['defeatScore'] + 100 * coefficient
                self.assertLess(threshold, 0, 'neutral score must exceed the defeat threshold')


if __name__ == '__main__':
    unittest.main()
