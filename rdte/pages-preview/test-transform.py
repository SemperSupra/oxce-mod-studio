#!/usr/bin/env python3
"""Check the exact replay oracle and reject any altered input."""
from pathlib import Path
import hashlib, subprocess, sys, tempfile
here = Path(__file__).resolve().parent
full_raw = (here.parent / 'runtime-host/test/browser-app.mjs').read_bytes()
# Verify the additive touch lane separately, then replay the historical
# byte-identity checks against the unmodified integration oracle.
touch_start = b'  // Compare the stock platform hint with the ModLab widget observer.'
touch_end = b'  assert.deepEqual(errors, []);'
assert full_raw.count(touch_start) == 1
touch_at = full_raw.index(touch_start)
touch_stop = full_raw.index(touch_end, touch_at)
touch_lane = full_raw[touch_at:touch_stop]
for marker in (b"'stock', 'modlab'", b"'sdl-key-repeat-hint'", b"'modlab-textedit'",
               b"assert.equal(saved.bases[0].name, 'Touch Base')"):
    assert marker in touch_lane, marker
raw = full_raw[:touch_at] + full_raw[touch_stop:]
new_click = b"await page.locator('#game-text-submit').click();"
assert raw.count(new_click) == 4
raw = raw.replace(new_click, b"await page.getByRole('button', { name: 'Send and Enter' }).click();")
send_click = b"await page.locator('#game-text-send').click();"
assert raw.count(send_click) == 2
raw = raw.replace(send_click, b"await page.getByRole('button', { name: 'Send text', exact: true }).click();")
assert b"getByRole('button', { name: 'Send text'" not in full_raw
assert b"getByRole('button', { name: 'Send and Enter'" not in full_raw

# Correct only the interaction after cancellation diagnostics; preserve both
# earlier A05 cancel checks and the entire named-save/readback/quit/resume tail.
corr_start = b'  // From the still-open pause menu, explicitly choose a *fresh* save row.'
corr_end = b"  // The host's generic status may still describe the earlier quicksave."
if raw.count(corr_start) != 1 or raw.count(corr_end) != 1 or raw.index(corr_start) >= raw.index(corr_end):
    raise SystemExit('A05 corrective interaction boundaries missing or ambiguous')
if (hashlib.sha256(raw[:raw.index(corr_start)]).hexdigest() != 'cb6c2db9725e6ed697b7b0d1ef958be344be84d7c4495fe80d87e990aeecb6f3' or
    hashlib.sha256(raw[raw.index(corr_end):]).hexdigest() != 'ba75366c6bf127c54aa41f87c4fd42859f717c16626940d7d4c4e2983e9931b2'):
    raise SystemExit('A05-corrective changed the earlier cancel or subsequent save/quit/resume oracle')
print('PASS A05 corrective preserves cancellation and entire named-save/readback/quit/resume tail')
# Removing exactly the additive A05 lane must recover byte-identical A04.
a05_start = b'  // Additional isolated A05 geoscape-only native named-save-and-leave lane.'
a05_end = b'  // Return to the original campaign for the unchanged ModLab qualification.'
if raw.count(a05_start) != 1 or raw.count(a05_end) != 1 or raw.index(a05_start) >= raw.index(a05_end):
    raise SystemExit('A05 lane boundaries missing or ambiguous')
a05_lane = raw[raw.index(a05_start):raw.index(a05_end)]
a04 = raw[:raw.index(a05_start)] + raw[raw.index(a05_end):]
a04_sha = hashlib.sha1(b'blob '+str(len(a04)).encode()+b'\0'+a04).hexdigest()
if a04_sha != 'e3a251393ad078e9ba4e6b12228383e4681741c4':
    raise SystemExit(f'Qualified A04 oracle changed: {a04_sha}')
if a05_lane.count(b'await nativeF5(') != 2 or b"page.keyboard.press('F5')" in a05_lane:
    raise SystemExit('A05 must reuse single-press native F5 only for baseline and subsequent recovery')
print('PASS exact A04 oracle preserved; A05 uses explicit native named Save and single-press baseline/recovery')
# Removing exactly the additive A04 lane must recover byte-identical A03-CORR.
start = b'  // Additional isolated actual-browser qualification lane.'
end = b'  // The actual instrumented engine is a second compiled executable.'
if a04.count(start) != 1 or a04.count(end) != 1 or a04.index(start) >= a04.index(end):
    raise SystemExit('A04 lane boundaries missing or ambiguous')
lane = a04[a04.index(start):a04.index(end)]
a03 = a04[:a04.index(start)] + a04[a04.index(end):]
prior = hashlib.sha1(b'blob '+str(len(a03)).encode()+b'\0'+a03).hexdigest()
if prior != '02ebcbcb80bf9bca81964004872a7e6d9b86d810':
    raise SystemExit(f'Corrected A03 oracle changed: {prior}')
if lane.count(b"page.keyboard.press('F5')") != 1:
    raise SystemExit('A04 native F5 must be single-press')
print('PASS exact A03-CORR oracle preserved; one A04 F5 input site')
raw = full_raw
for mode, changed in (([], False), ([], True), (['-O'], True)):
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / 'browser-app.mjs'
        src.write_bytes(raw + (bytes([10]) + b'// alternate input' if changed else b''))
        result = subprocess.run([sys.executable, *mode, str(here / 'transform.py'), str(src)], capture_output=True, text=True)
        generated = src.with_name('browser-pages-path-generated.mjs')
        if changed:
            assert result.returncode != 0 and not generated.exists(), result
            assert 'Oracle input blob mismatch' in result.stderr, result
        else:
            assert result.returncode == 0, result.stderr
            out = generated.read_text()
            for marker in ('observations.viewportFit = measurements', "toHaveText('Game session ended')", "locator('#return-to-workshop')).toBeEnabled()", 'assert.deepEqual(outside,[])', 'assert.deepEqual(errors, [])', 'observations.workerScope', "Loading last saved game", 'assert.notEqual(recovered.sha256, restored.sha256', "quitCampaign('13d-host-resume-quit')", 'assert.equal(resumedEnd.exitCode, 0)', 'observations.multiSlotRecovery', 'sourceSlotsUnchanged: true', 'The selected save changed or was corrupted', 'assert.deepEqual(olderRecovery.game.bases, first.game.bases)', 'assert.notEqual(olderRecovery.sha256, first.sha256', 'assert.equal(multiEnd.exitCode, 0)', 'observations.safeNamedSave', 'postDiagnosticHitChecks', 'after.inViewport && after.hitsCanvas', "await canvas.scrollIntoViewIfNeeded()", 'a05-05a-named-row-before-confirmation', 'Typing a fresh name committed before confirmation', 'Cancelled native named save changed committed slots', 'matchedNativeCapture: true', 'Ordinary native exit changed committed slots', 'Offline page did not recover exact committed rows', 'Named continuation modified either original slot', "a05.qualification = 'PASS'"):
                assert marker in out, marker
            subprocess.run(['node', '--check', str(generated)], check=True)
        print('PASS', 'changed' if changed else 'exact', 'optimized' if mode else 'normal')
