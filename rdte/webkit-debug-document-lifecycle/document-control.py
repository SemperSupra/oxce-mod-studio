"""Vary only the document used for playable ModLab startup after validation."""
from pathlib import Path
import sys

target = Path(sys.argv[1])
source = target.read_text(encoding="utf-8")
anchor = "  observations.replayPhase = 'modlab-debug-start';"
assert source.count(anchor) == 1
control = """  const lifecycle = process.env.WEBKIT_DEBUG_DOCUMENT;
  assert.ok(['same-document', 'fresh-document'].includes(lifecycle));
  assert.equal(treatment, 'closed-origin');
  observations.debugDocumentLifecycle = lifecycle;
  observations.replayPhase = 'modlab-debug-document';
  if (lifecycle === 'fresh-document') {
    await page.close();
    page = await context.newPage();
    page.on('pageerror', error => {
      errors.push(String(error));
      (observations.pageErrorDetails ??= []).push({
        phase: observations.replayPhase,
        message: String(error),
        stack: error.stack ?? null,
      });
    });
    const response = await page.goto(url);
    assert.ok(response?.ok(), 'Fresh debug document must load with the origin stopped');
  }
  const debugDocument = await page.evaluate(async () => ({
    url: location.href,
    controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
    scope: (await navigator.serviceWorker?.getRegistration())?.scope ?? null,
  }));
  assert.deepEqual(debugDocument, observations.offlineNavigation);
  await assert.rejects(fetch(url, { signal: AbortSignal.timeout(3_000) }),
    error => error.cause?.code === 'ECONNREFUSED');
  observations.debugDocument = { ...debugDocument, originRefused: true };
  await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();
"""
source = source.replace(anchor, control + anchor)

quit_before = """async function quitCampaign() {
  await page.locator('#canvas').focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await clickNative(256, 210);"""
quit_after = """let quitSequence = 0;
async function quitCampaign() {
  // Open the visible geoscape Options control and verify the resulting menu.
  await clickNative(576, 108);
  await waitForNativeFrame(page, 'pause', `${evidence}/quit-${++quitSequence}-pause.png`);
  await clickNative(256, 210);"""
assert source.count(quit_before) == 1
source = source.replace(quit_before, quit_after)

name_before = "await clickNative(320, 205); await page.keyboard.type('Web Base', { delay: 50 });"
name_after = """await clickNative(320, 205);
  await page.waitForTimeout(300);
  await page.keyboard.type('Web Base', { delay: 125 });
  await page.waitForTimeout(300);"""
assert source.count(name_before) == 1
target.write_text(source.replace(name_before, name_after), encoding="utf-8")
