"""Attribute captured page errors to the unmodified replay's startup phases."""
from pathlib import Path
import sys

target = Path(sys.argv[1])
source = target.read_text(encoding="utf-8")
handler = "page.on('pageerror', error => errors.push(String(error)));"
assert source.count(handler) == 2
source = source.replace(handler, """page.on('pageerror', error => {
    errors.push(String(error));
    (observations.pageErrorDetails ??= []).push({
      phase: observations.replayPhase,
      message: String(error),
      stack: error.stack ?? null,
    });
  });""")

for anchor, phase in (
    ("await prepare(); await screenshot('02-main-menu');", "stock-online"),
    ("await prepare(); await clickNative(220, 256);", "stock-offline"),
    ("const validation = await diagnostics('14-modlab-validation');", "validation-complete"),
    ("await prepare('modlab');", "modlab-debug-start"),
    ("const debugSave = await exportedSave('16-modlab-shared-save');", "modlab-debug-save"),
):
    assert source.count(anchor) == 1, anchor
    source = source.replace(anchor, f"observations.replayPhase = '{phase}';\n  {anchor}")

target.write_text(source, encoding="utf-8")
