#!/usr/bin/env python3
"""Verify the exact retained R4 experimental Cabin rather than rebuilding it."""
import pathlib
import runpy
import sys
archive,root=sys.argv[1:]
module=runpy.run_path(str(pathlib.Path(__file__).resolve().parents[1]/'r3/archive.py'))
module['PINS']['r4']=('165f81612c679cc34a4bb139143cc2f094d667d1b1153a8f12550e0e08de476c',1871)
module['unpack']('r4',archive,root)
