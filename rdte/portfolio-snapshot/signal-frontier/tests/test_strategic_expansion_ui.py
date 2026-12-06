"""R6 stock strategic presentation contract, not engine/gameplay acceptance."""
from pathlib import Path
import re
import unittest

ROOT=Path(__file__).resolve().parents[1]/"user/mods/signal-frontier"

class ExpansionPresentationTests(unittest.TestCase):
    def test_confirm_interface(self):
        text=(ROOT/"Ruleset/11-display.rul").read_text()
        block=re.search(r"(?ms)^  - type: transferConfirm\n(.*?)(?=^  - type: )",text)
        self.assertIsNotNone(block)
        self.assertIn("backgroundImage: BACK01.SCR",block[1])
        self.assertIn("palette: PAL_BASESCAPE",block[1])
        for key in ("palette","window","button","text"):
            self.assertEqual(len(re.findall(r"(?m)^    - id: "+key+r"$",block[1])),1,key)
    def test_new_base_and_transfer_localization(self):
        text=(ROOT/"Language/en-US.yml").read_text()
        required=["STR_COST_","STR_AREA_","STR_COST","STR_SELECT_POSITION_FOR_ACCESS_LIFT","STR_TRANSFER_ITEMS_TO","STR_ITEMS_AT_DESTINATION","STR_FACILITY_IN_USE_STORAGE","STR_FACILITY_IN_USE_QUARTERS","STR_FACILITY_IN_USE_LABORATORIES","STR_FACILITY_IN_USE_WORKSHOPS","STR_FACILITY_IN_USE_HANGARS","STR_FACILITY_IN_USE_PSI_LABS","STR_FACILITY_IN_USE_GYMS","STR_FACILITY_IN_USE_PRISONS","STR_FACILITY_IN_USE","STR_CANNOT_UPGRADE_FACILITY_ALREADY_UPGRADING","STR_CANNOT_UPGRADE_FACILITY_WRONG_SIZE","STR_CANNOT_UPGRADE_FACILITY_WRONG_TYPE","STR_CANNOT_UPGRADE_FACILITY_DISALLOWED","STR_CANNOT_BUILD_QUEUE_OFF","STR_FACILITY_FORBIDDEN_BY_OTHER","STR_FACILITY_OTHER_FORBIDDEN_BY_THIS","STR_CANNOT_BUILD_UPGRADE_ONLY"]
        for key in required:
            self.assertEqual(len(re.findall(r"(?m)^  "+key+r": ",text)),1,key)
        for key in ("STR_COST_","STR_AREA_","STR_TRANSFER_ITEMS_TO"):
            self.assertIn("{0}",next(l for l in text.splitlines() if l.startswith("  "+key+": ")))
if __name__=="__main__":
    unittest.main()
