#!/usr/bin/env python3
"""Check the exact replay oracle and reject any altered input."""
from pathlib import Path
import hashlib, subprocess, sys, tempfile
here = Path(__file__).resolve().parent
raw = (here.parent / 'runtime-host/test/browser-app.mjs').read_bytes()
# Removing exactly the additive A04 lane must recover byte-identical A03-CORR.
start = b'  // Additional isolated actual-browser qualification lane.'
end = b'  // The actual instrumented engine is a second compiled executable.'
if raw.count(start) != 1 or raw.count(end) != 1 or raw.index(start) >= raw.index(end):
    raise SystemExit('A04 lane boundaries missing or ambiguous')
lane = raw[raw.index(start):raw.index(end)]
a03 = raw[:raw.index(start)] + raw[raw.index(end):]
prior = hashlib.sha1(b'blob '+str(len(a03)).encode()+b'\0'+a03).hexdigest()
if prior != '02ebcbcb80bf9bca81964004872a7e6d9b86d810':
    raise SystemExit(f'Corrected A03 oracle changed: {prior}')
if lane.count(b"page.keyboard.press('F5')") != 1:
    raise SystemExit('A04 native F5 must be single-press')
print('PASS exact A03-CORR oracle preserved; one A04 F5 input site')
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
            for marker in ('observations.viewportFit = measurements', "toHaveText('Game session ended')", "locator('#return-to-workshop')).toBeEnabled()", 'assert.deepEqual(outside,[])', 'assert.deepEqual(errors, [])', 'observations.workerScope', "Loading last saved game", 'assert.notEqual(recovered.sha256, restored.sha256', "quitCampaign('13d-host-resume-quit')", 'assert.equal(resumedEnd.exitCode, 0)', 'observations.multiSlotRecovery', 'sourceSlotsUnchanged: true', 'The selected save changed or was corrupted', 'assert.deepEqual(olderRecovery.game.bases, first.game.bases)', 'assert.notEqual(olderRecovery.sha256, first.sha256', 'assert.equal(multiEnd.exitCode, 0)'):
                assert marker in out, marker
            subprocess.run(['node', '--check', str(generated)], check=True)
        print('PASS', 'changed' if changed else 'exact', 'optimized' if mode else 'normal')
