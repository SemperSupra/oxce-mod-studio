import unittest
from inventory import validate

class TestInventory(unittest.TestCase):
    def test_isolation(self):
        def row(name, campaign="signal-frontier.resume-test", digest="a"*64):
            return (("signal-frontier",campaign,name),digest)
        slot="start.sav"
        good=[row(slot,"signal-frontier.campaign-1"),row(slot),row("_quick_.asav"),row("_autogeo_.asav")]
        tactical=row("_autobattle_.asav")
        for extra in [[],[tactical]]:
            rows=good+extra
            validate(rows,slot,"a"*64)
            for i in range(4):
                with self.assertRaises(ValueError):
                    validate(rows[:i]+rows[i+1:],slot,"a"*64)
            for bad in [rows+[row("other.sav")],rows+[tactical,tactical],
                        rows+[row("_autobattle_.asav","signal-frontier.campaign-1")],
                        rows+[row(slot,"signal-frontier.resume-other")],
                        [rows[0],row(slot,digest="b"*64)]+rows[2:],
                        [rows[0],row(slot,"signal-frontier.campaign-1")]+rows[2:],
                        rows+[(("elsewhere","bad",slot),"a"*64)]]:
                with self.assertRaises(ValueError):
                    validate(bad,slot,"a"*64)
