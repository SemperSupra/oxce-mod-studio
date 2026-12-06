"""Source contract for ordinary craft equipment and stock optional quantity controls."""
from pathlib import Path
import re
import unittest

ROOT=Path(__file__).resolve().parents[1]/"user/mods/signal-frontier"

class EquipmentPresentationTests(unittest.TestCase):
    def test_stock_touch_elements_are_explicit(self):
        text=(ROOT/"Ruleset/11-display.rul").read_text()
        block=re.search(r"(?ms)^  - type: craftEquipment\n(.*?)(?=^  - type: )",text)
        self.assertIsNotNone(block)
        for key in ("button","button2","touchButton","text","list","ammoColor","errorMessage","errorPalette"):
            self.assertEqual(len(re.findall(r"(?m)^    - id: "+key+r"$",block[1])),1,key)
    def test_field_guide_matches_stock_transfer_directions(self):
        text=(ROOT/"Language/en-US.yml").read_text()
        lines=[l for l in text.splitlines() if l.startswith("  STR_SF_ARCHIVE_INSTRUMENT_TEXT:")]
        self.assertEqual(len(lines),1)
        self.assertIn("left number is stores; right number is on craft",lines[0])
        self.assertIn("Left arrows unload; right arrows load",lines[0])
        self.assertIn("Right-click arrows for bulk moves",lines[0])
        self.assertIn("Touch: select 1, 10 or 100",lines[0])
if __name__=="__main__":
    unittest.main()
