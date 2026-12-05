#!/usr/bin/env python3
"""Use the existing host packager with independently measured public engines."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

if len(sys.argv) != 4:
    raise SystemExit('usage: assemble-current.py PINNED_HOST CONTENT_DIRECTORY NEW_OUTPUT_DIRECTORY')
host, content, output = (Path(arg).resolve() for arg in sys.argv[1:])
inputs = json.loads((Path(__file__).with_name('inputs.json')).read_text())
head = subprocess.check_output(['git', '-C', str(host), 'rev-parse', 'HEAD'], text=True).strip()
if head != inputs['hostCommit']:
    raise ValueError('Host checkout differs from the frozen source input')
spec = importlib.util.spec_from_file_location('measured_host_assembly', host / 'test/prepare-browser-app.py')
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)
prepare.ENGINE_PACKAGES = inputs['enginePackages']
prepare.main(content, output)
(output / 'progressive-inputs.json').write_text(json.dumps(inputs, indent=2) + '\n')
