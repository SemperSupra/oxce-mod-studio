"""Instrument the exact generated #131 WebKit runner with one named network treatment."""
from pathlib import Path
import sys

target = Path(sys.argv[1])
source = target.read_text(encoding="utf-8")

def replace_one(before, after):
    global source
    if source.count(before) != 1:
        raise ValueError(f"Expected one generated runner anchor: {before!r}")
    source = source.replace(before, after)

replace_one("await page.close(); await context.setOffline(true);", """assert.equal(browserName, 'webkit');
  const treatment = process.env.WEBKIT_NETWORK_TREATMENT;
  assert.ok(['browser-offline', 'closed-origin'].includes(treatment));
  observations.networkTreatment = treatment;
  observations.onlineController = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null);
  assert.ok(observations.onlineController, 'Service worker must control the initial page');
  await page.close();
  if (treatment === 'closed-origin') {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
    assert.equal(server.listening, false);
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(3_000) }),
      error => error.cause?.code === 'ECONNREFUSED');
    observations.originProbe = 'ECONNREFUSED_BEFORE_FRESH_NAVIGATION';
  } else {
    await context.setOffline(true);
  }""")
replace_one("await page.goto(url); await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();\n  await prepare();",
    """const offlineResponse = await page.goto(url);
  assert.ok(offlineResponse?.ok(), 'Fresh offline document must load');
  observations.offlineNavigation = await page.evaluate(async () => ({
    url: location.href,
    controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
    scope: (await navigator.serviceWorker?.getRegistration())?.scope ?? null,
  }));
  assert.equal(observations.offlineNavigation.url, url);
  assert.equal(observations.offlineNavigation.scope, url);
  assert.equal(observations.offlineNavigation.controller, observations.onlineController);
  if (treatment === 'closed-origin') {
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(3_000) }),
      error => error.cause?.code === 'ECONNREFUSED');
    observations.originProbe = 'ECONNREFUSED_BEFORE_AND_AFTER_FRESH_NAVIGATION';
  }
  await page.locator('#project-name').filter({ hasText: 'Signal Frontier' }).waitFor();
  await prepare();""")
replace_one("await context.setOffline(false);", """if (treatment === 'closed-origin') {
    await new Promise((resolve, reject) => {
      const onError = error => reject(error);
      server.once('error', onError);
      server.listen(Number(new URL(url).port), '127.0.0.1', () => {
        server.off('error', onError);
        resolve();
      });
    });
    const online = await fetch(url, { signal: AbortSignal.timeout(3_000) });
    assert.equal(online.ok, true);
    await online.body?.cancel();
  } else {
    await context.setOffline(false);
  }""")
replace_one("await browser.close(); await new Promise(resolve => server.close(resolve));",
    """await browser.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));""")
target.write_text(source, encoding="utf-8")
