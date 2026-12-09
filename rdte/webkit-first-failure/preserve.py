"""Preserve original replay exceptions and crash evidence without relaxing assertions."""
from pathlib import Path
import sys

target = Path(sys.argv[1])
source = target.read_text(encoding="utf-8")

def replace_exact(before, after, count=1):
    global source
    actual = source.count(before)
    if actual != count:
        raise ValueError(f"Expected {count} occurrences, found {actual}: {before!r}")
    source = source.replace(before, after)

replace_exact("let page;", """let page;
const crashedPages = new WeakSet();
observations.screenshotAttempts = [];
observations.targetCrashes = [];
function recordCrash(target) {
  crashedPages.add(target);
  observations.targetCrashes.push({
    phase: observations.replayPhase ?? null,
    screenshot: observations.screenshotAttempts.at(-1)?.name ?? null,
    time: new Date().toISOString(),
  });
}
function recordFailure(error, phase) {
  observations.result = 'FAIL';
  process.exitCode = 1;
  const detail = { phase, message: String(error), stack: error?.stack ?? null };
  if (!observations.firstFailure) {
    observations.firstFailure = detail;
    observations.error = detail.message;
  } else {
    (observations.secondaryFailures ??= []).push(detail);
  }
}""")

# Bind the actual target to its own closure even when the outer page variable changes.
replace_exact("page.on('pageerror', error => {", """((target) => target.on('crash', () => recordCrash(target)))(page);
  page.on('pageerror', error => {""", 3)

replace_exact("async function screenshot(name) { await page.screenshot({ path: "+chr(96)+"${evidence}/${name}.png"+chr(96)+", fullPage: true }); }",
"""async function screenshot(name) {
  const attempt = { name, phase: observations.replayPhase ?? null, state: 'STARTED' };
  observations.screenshotAttempts.push(attempt);
  try {
    await page.screenshot({ path: """+chr(96)+"""${evidence}/${name}.png"""+chr(96)+""", fullPage: true });
    attempt.state = 'PASS';
  } catch (error) {
    attempt.state = 'FAIL'; attempt.error = String(error);
    throw error;
  }
}""")

replace_exact("observations.result = 'FAIL'; observations.error = String(error); process.exitCode = 1;",
              "recordFailure(error, observations.replayPhase ?? 'replay');")
replace_exact("if(page&&!page.isClosed())observations.audioTapDiagnostic=",
              "if(page&&!page.isClosed()&&!crashedPages.has(page))observations.audioTapDiagnostic=")
replace_exact("if (page && !page.isClosed()) {",
              "if (page && !page.isClosed() && !crashedPages.has(page)) {")
replace_exact("await screenshot('final'); observations.visibleError = await page.locator('#error').textContent().catch(() => null);",
"""try { await screenshot('final'); }
    catch (error) { recordFailure(error, 'final-screenshot'); }
    if (!crashedPages.has(page)) observations.visibleError = await page.locator('#error').textContent({timeout: 3000}).catch(() => null);""")
# A screenshot crash must not trigger more page evaluations, and any target crash
# must fail the run even if a future version of the replay catches it.
replace_exact("observations.serviceWorker = await page.evaluate(async () => {",
              "if (!crashedPages.has(page)) observations.serviceWorker = await page.evaluate(async () => {")
replace_exact("await writeFile("+chr(96)+"${evidence}/pwa-observations.json"+chr(96)+", JSON.stringify(observations, null, 2) + '\\n');",
"""if (observations.targetCrashes.length && observations.result !== 'FAIL') {
    recordFailure(new Error('Browser target crashed during replay or cleanup'), 'target-crash');
  }
  await writeFile("""+chr(96)+"""${evidence}/pwa-observations.json"""+chr(96)+""", JSON.stringify(observations, null, 2) + '\\n');""")
target.write_text(source, encoding="utf-8")
