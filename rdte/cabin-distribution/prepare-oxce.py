#!/usr/bin/env python3
"""Use existing strict archive verifier with the exact qualified PR70 input."""
import pathlib
import runpy
import sys
module=runpy.run_path(str(pathlib.Path(__file__).resolve().parent.parent/'cedar/r3/archive.py'))
module['PINS']['cdre']=('2f96174f24f84bdda2b0795a7c19d7c5f0f5e88f68ce805a88d0245da4450927',1871)
module['unpack']('cdre',*sys.argv[1:])
