"""Adapt only the WebKit native Options sequence in the generated oracle."""
from pathlib import Path
import sys

generated = Path(sys.argv[1])
source = generated.read_text(encoding="utf-8")
before = """  await page.locator('#canvas').focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await screenshot('05-pause'); await clickNative(256, 262); await clickNative(96, 72);
  await screenshot('06-audio-before');
  // The source-backed native slider clamps at its left endpoint.
  await clickNative(200, 116); await screenshot('07-audio-after'); await clickNative(116, 368);"""
after = """  await page.locator('#canvas').focus(); await page.keyboard.press('Escape');
  await waitForNativeFrame(page, 'pause', `${evidence}/05-readiness-pause.png`);
  await screenshot('05-pause'); await clickNative(256, 262);
  await waitForNativeFrame(page, 'options', `${evidence}/05-readiness-options.png`);
  await clickNative(96, 72);
  await waitForNativeFrame(page, 'audio', `${evidence}/06-readiness-audio.png`);
  await screenshot('06-audio-before');
  // The source-backed native slider clamps at its left endpoint.
  await clickNative(200, 116);
  await waitForNativeFrame(page, 'zero', `${evidence}/07-readiness-zero.png`);
  await screenshot('07-audio-after'); await clickNative(116, 368);"""
assert source.count(before) == 1
source = "import { waitForNativeFrame } from '../../preview-browser-readiness/native-options-readiness.mjs';\n" + source.replace(before, after)
generated.write_text(source, encoding="utf-8")
