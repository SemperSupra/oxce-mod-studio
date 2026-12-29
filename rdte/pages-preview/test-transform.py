#!/usr/bin/env python3
"""Check the exact replay oracle and reject any altered input."""
from pathlib import Path
import os, shutil
import hashlib, subprocess, sys, tempfile
here = Path(__file__).resolve().parent
raw = (here.parent / 'runtime-host/test/browser-app.mjs').read_bytes()
# Correct only the interaction after cancellation diagnostics; preserve both
# earlier A05 cancel checks and the entire named-save/readback/quit/resume tail.
corr_start = b'  // From the still-open pause menu, explicitly choose a *fresh* save row.'
corr_end = b"  // The host's generic status may still describe the earlier quicksave."
if raw.count(corr_start) != 1 or raw.count(corr_end) != 1 or raw.index(corr_start) >= raw.index(corr_end):
    raise SystemExit('A05 corrective interaction boundaries missing or ambiguous')
if (hashlib.sha256(raw[:raw.index(corr_start)]).hexdigest() != '4a3f8555fc4f119812ec0f301329d0167719bc575b978981a8627d726e818f9a' or
    hashlib.sha256(raw[raw.index(corr_end):]).hexdigest() != '956bce215d8371d95e6cc6f231f68521ee1e912a8bc538f58d1541f8aaff4d5c'):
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
if a04_sha != 'e559b7b14b97fe60e6cdbbe950c91f633d0aca4f':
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
if prior != '58abdd39499de8c4ba89d96b82f777ee3c361dce':
    raise SystemExit(f'Corrected A03 oracle changed: {prior}')
if lane.count(b"page.keyboard.press('F5')") != 1:
    raise SystemExit('A04 native F5 must be single-press')
print('PASS exact A03-CORR oracle preserved; one A04 F5 input site')
for mode, changed in (([], False), ([], True), (['-O'], True)):
    with tempfile.TemporaryDirectory(dir=here) as tmp:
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
            for marker in ('observations.viewportFit = measurements', "toHaveText('Game session ended')", "locator('#return-to-workshop')).toBeEnabled()", 'assert.deepEqual(outside,[])', 'assert.deepEqual(errors, [])', 'observations.workerScope', "Loading last saved game", 'assert.notEqual(recovered.sha256, restored.sha256', "quitCampaign('13d-host-resume-quit')", 'assert.equal(resumedEnd.exitCode, 0)', 'observations.multiSlotRecovery', 'sourceSlotsUnchanged: true', 'The selected save changed or was corrupted', 'assert.deepEqual(olderRecovery.game.bases, first.game.bases)', 'assert.notEqual(olderRecovery.sha256, first.sha256', 'assert.equal(multiEnd.exitCode, 0)', 'observations.safeNamedSave', 'postDiagnosticHitChecks', 'after.inViewport && after.hitsCanvas', "await canvas.scrollIntoViewIfNeeded()", 'a05-05a-named-row-before-confirmation', 'Typing a fresh name committed before confirmation', 'Cancelled native named save changed committed slots', 'matchedNativeCapture: true', 'Ordinary native exit changed committed slots', 'Offline page did not recover exact committed rows', 'Named continuation modified either original slot', "a05.qualification = 'PASS'", 'allSixProfilesDisclosed', 'strategicProfileNativeStarts', "await selectSavedSlot('_quick_.asav')", "reloaded.game.bases[0].scientists, spec.scientists", 'resumeSelectionBoundToSource: true', 'followOnCampaignDelivery'):
                assert marker in out, marker
            node = shutil.which('node')
            if not node:
                raise SystemExit('node is required for generated replay syntax validation')
            generated_from_here = generated.relative_to(here)
            command = [node, '--check', str(generated_from_here)]
            if os.name == 'nt' and Path(node).suffix.lower() in {'.cmd', '.bat'}:
                subprocess.run(subprocess.list2cmdline(['node', '--check', generated_from_here.as_posix()]),
                               check=True, shell=True, cwd=here)
            else:
                subprocess.run(command, check=True)
        print('PASS', 'changed' if changed else 'exact', 'optimized' if mode else 'normal')
