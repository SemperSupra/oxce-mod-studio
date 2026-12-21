#!/usr/bin/env python3
"""Check the exact replay oracle and reject any altered input."""
from pathlib import Path
import subprocess, sys, tempfile
here = Path(__file__).resolve().parent
raw = (here.parent / 'runtime-host/test/browser-app.mjs').read_bytes()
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
            for marker in ('observations.viewportFit = measurements', "toHaveText('Game session ended')", "locator('#return-to-workshop')).toBeEnabled()", 'assert.deepEqual(outside,[])', 'assert.deepEqual(errors, [])', 'observations.workerScope', "Loading last saved game", 'assert.notEqual(recovered.sha256, restored.sha256', "quitCampaign('13d-host-resume-quit')", 'assert.equal(resumedEnd.exitCode, 0)'):
                assert marker in out, marker
            subprocess.run(['node', '--check', str(generated)], check=True)
        print('PASS', 'changed' if changed else 'exact', 'optimized' if mode else 'normal')
