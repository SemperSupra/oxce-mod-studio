"""Unit tests and negative controls for probe_windows.verify_native_screenshot."""

import pathlib
import sys
import unittest
from PIL import Image, ImageDraw

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import probe_windows


R8_ROOT = pathlib.Path(
    r"C:\Users\Mark\.gemini\antigravity-cli\brain\5443b1a3-83d5-40f2-aa57-e400edb9ee61\scratch\r8-evidence\evidence"
)
R8_ROOT_2 = pathlib.Path(
    r"C:\Users\Mark\.gemini\antigravity-cli\brain\5443b1a3-83d5-40f2-aa57-e400edb9ee61\scratch\r8-evidence-2\evidence"
)
PR141_ROOT = pathlib.Path(
    r"C:\Users\Mark\.gemini\antigravity-cli\brain\5443b1a3-83d5-40f2-aa57-e400edb9ee61\scratch\pr141-evidence\evidence"
)


class ProbeOracleTests(unittest.TestCase):
    def test_synthetic_negative_controls_fail_closed(self):
        blank_black = Image.new("RGB", (960, 600), (0, 0, 0))
        blank_navy = Image.new("RGB", (960, 600), (30, 45, 74))
        for img in (blank_black, blank_navy):
            for kind in ("geoscape", "pause", "save-list", "save-name", "load-list", "options", "options-confirmation"):
                with self.assertRaises(RuntimeError, msg=f"blank accepted as {kind}"):
                    probe_windows.verify_native_screenshot(img, kind, "blank")

        wrong_size = Image.new("RGB", (800, 600), (10, 20, 30))
        with self.assertRaises(RuntimeError):
            probe_windows.verify_native_screenshot(wrong_size, "save-list", "wrong-size")

        # Non-3x3 aligned occlusion (e.g. a 1px anti-aliased Windows dialog box)
        non_grid = Image.new("RGB", (960, 600), (30, 45, 74))
        draw = ImageDraw.Draw(non_grid)
        for i in range(25):
            draw.rectangle((100 + i, 100 + i, 300, 300), fill=(i * 10, 40, 80))
        with self.assertRaises(RuntimeError):
            probe_windows.verify_native_screenshot(non_grid, "save-list", "non-grid-occlusion")

    def test_synthetic_state_geometry_and_occlusion_controls(self):
        # Build minimal 320x200@3x synthetic save-list image
        logical = Image.new("RGB", (320, 200), (30, 45, 74))
        d = ImageDraw.Draw(logical)
        d.rectangle((0, 0, 319, 199), outline=(70, 170, 160))
        # Title text stripes at x=80..220, y=8..20
        for i, col in enumerate(((150, 170, 60), (130, 150, 50), (110, 130, 40), (90, 110, 30))):
            d.line((80, 10 + i * 2, 220, 10 + i * 2), fill=col)
        # Left SAVE GAME button (60..139, 174..186) and right Cancel button (180..259, 174..186)
        for bx0, bx1 in ((60, 139), (180, 259)):
            d.rectangle((bx0, 174, bx1, 186), fill=(25, 115, 105), outline=(90, 190, 180))
            d.line((bx0 + 10, 179, bx1 - 10, 179), fill=(180, 220, 210))
            d.line((bx0 + 10, 181, bx1 - 10, 181), fill=(10, 50, 45))
        save_list_img = logical.resize((960, 600), Image.Resampling.NEAREST)
        probe_windows.verify_native_screenshot(save_list_img, "save-list", "synthetic-save-list")

        # Wrong-state negative controls on synthetic save-list
        for bad_kind in ("geoscape", "pause", "options", "options-confirmation", "save-name"):
            with self.assertRaises(RuntimeError, msg=f"synthetic save-list accepted as {bad_kind}"):
                probe_windows.verify_native_screenshot(save_list_img, bad_kind, "synthetic-save-list")

        # Occlusion negative controls on synthetic save-list (3x3-aligned)
        occluded_title = save_list_img.copy()
        ImageDraw.Draw(occluded_title).rectangle((180, 18, 780, 72), fill=(30, 45, 74))
        with self.assertRaises(RuntimeError):
            probe_windows.verify_native_screenshot(occluded_title, "save-list", "synthetic-occluded-title")

        occluded_btn = save_list_img.copy()
        ImageDraw.Draw(occluded_btn).rectangle((540, 522, 780, 558), fill=(30, 45, 74))
        with self.assertRaises(RuntimeError):
            probe_windows.verify_native_screenshot(occluded_btn, "save-list", "synthetic-occluded-btn")

    def test_retained_r8_and_pr141_positive_and_cross_state_controls(self):
        if not R8_ROOT.exists() or not PR141_ROOT.exists():
            self.skipTest("retained R8/PR141 evidence directories not present locally")

        # R8 positive controls (including 15-color save-list screen002.png)
        r8_cases = [
            (R8_ROOT / "stock-geoscape.png", "geoscape"),
            (R8_ROOT / "stock-pause.png", "pause"),
            (R8_ROOT / "stock-live-native-files" / "screen002.png", "save-list"),
        ]
        if (R8_ROOT_2 / "stock-live-native-files" / "screen006.png").exists():
            r8_cases.append((R8_ROOT_2 / "stock-live-native-files" / "screen006.png", "options"))
        for path, kind in r8_cases:
            with Image.open(path) as img:
                probe_windows.verify_native_screenshot(img, kind, path.name)

        # Wrong-state negative controls on R8 images
        wrong_pairs = [
            (R8_ROOT / "stock-geoscape.png", ("pause", "save-list", "options", "options-confirmation")),
            (R8_ROOT / "stock-pause.png", ("geoscape", "save-list", "options", "options-confirmation")),
            (R8_ROOT / "stock-live-native-files" / "screen002.png", ("geoscape", "pause", "options", "options-confirmation")),
        ]
        for path, bad_kinds in wrong_pairs:
            with Image.open(path) as img:
                for bad_kind in bad_kinds:
                    with self.assertRaises(RuntimeError, msg=f"{path.name} accepted as {bad_kind}"):
                        probe_windows.verify_native_screenshot(img, bad_kind, path.name)

        # Occlusion negative controls on R8 save-list (occlude title or buttons on 3x3 grid)
        with Image.open(R8_ROOT / "stock-live-native-files" / "screen002.png") as base:
            occluded_title = base.copy()
            ImageDraw.Draw(occluded_title).rectangle((180, 18, 780, 72), fill=(30, 45, 74))
            with self.assertRaises(RuntimeError):
                probe_windows.verify_native_screenshot(occluded_title, "save-list", "occluded-title")

            occluded_btn = base.copy()
            ImageDraw.Draw(occluded_btn).rectangle((540, 528, 780, 552), fill=(30, 45, 74))
            with self.assertRaises(RuntimeError):
                probe_windows.verify_native_screenshot(occluded_btn, "save-list", "occluded-btn")

        # All PR141 positive controls
        for path in sorted(PR141_ROOT.glob("*.png")):
            if "desktop" in path.name or "launcher" in path.name:
                continue
            stem = path.stem
            kind = probe_windows._screen_kind_from_label(stem)
            with Image.open(path) as img:
                probe_windows.verify_native_screenshot(img, kind, stem)


if __name__ == "__main__":
    unittest.main()
