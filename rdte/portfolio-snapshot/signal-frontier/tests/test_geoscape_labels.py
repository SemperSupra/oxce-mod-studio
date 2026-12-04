"""English Geoscape source-label constraint for the pinned stock font profile.

The native FONT_GEO_SMALL Latin atlas is uppercase, with 5px cells and
1px spacing; stock sidebar TextButton width is 63px.  This narrow test
is not a universal locale rule or proof of native display/AT acceptance.
"""
from pathlib import Path
import re
import unittest


class TestEnglishGeoscapeLabels(unittest.TestCase):
    def test_sidebar_labels_fit_stock_font_profile(self):
        text = (Path(__file__).resolve().parents[1] /
                "user/mods/signal-frontier/Language/en-US.yml").read_text(
                    encoding="utf-8")
        for key in ("STR_INTERCEPT", "STR_BASES", "STR_GRAPHS",
                    "STR_UFOPAEDIA_UC", "STR_OPTIONS_UC", "STR_FUNDING_UC"):
            with self.subTest(key=key):
                labels = re.findall(r'^  ' + re.escape(key) + r': "([^"]+)"$',
                                    text, re.MULTILINE)
                self.assertEqual(len(labels), 1)
                self.assertRegex(labels[0], r'^[A-Z]+(?: [A-Z]+)*$')
                self.assertLessEqual(len(labels[0]) * 6, 63)


if __name__ == "__main__":
    unittest.main()
