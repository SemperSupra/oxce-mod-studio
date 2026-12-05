#!/usr/bin/env python3
"""Copy only the six already published native observer files, with exact guards."""
import hashlib,json,shutil,sys
from pathlib import Path
source=Path(sys.argv[1]).resolve();engine=Path(sys.argv[2]).resolve();evidence=Path(sys.argv[3]).resolve()
expected={'src/CMakeLists.txt':'919378320a188def103045936327cfdae6e72754',
 'src/Engine/CompileObserver.h':'b78f2d6b030ebc54de7020c61619f109bd12bdee',
 'src/Engine/FileMap.cpp':'23a643406c9e0963d3ceb1b6c8262c33b78b2adf',
 'src/Engine/FileMap.h':'c1d26d98d8a0bf4b0f99901ddf65de2021b5537c',
 'src/Engine/Game.cpp':'2f6870db1ef5e3d2e4ca2e0759a5f068d14b1c34',
 'src/main.cpp':'d8c99d2b3d4db95aa4fad8d77a19aa7facff9799'}
files=[]
for path,blob in expected.items():
 b=(source/path).read_bytes();actual=hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest();assert actual==blob,(path,actual)
 files.append({'path':path,'gitBlob':blob,'sha256':hashlib.sha256(b).hexdigest(),'size':len(b)})
for entry in files:
 path=entry['path'];(engine/path).parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source/path,engine/path)
receipt={'repository':'SemperSupra/oxce-mod-studio','commit':'af3f9ec846c5745f756ae6041ba5977e4116411d','sourceRoot':'rdte/portfolio-snapshot/modlab','files':files,
 'scope':'Existing native compiler observer and validate-only mode; no JavaScript rules implementation'}
evidence.mkdir(parents=True,exist_ok=True);(evidence/'modlab-overlay.json').write_text(json.dumps(receipt,indent=2)+'\n')
