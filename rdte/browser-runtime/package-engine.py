#!/usr/bin/env python3
import hashlib,json,os,sys
from pathlib import Path
root=Path(sys.argv[1]).resolve();evidence=Path(sys.argv[2]).resolve()
variant=sys.argv[3] if len(sys.argv)>3 else 'stock'
assert variant in ('stock','modlab')
files=[]
for p in sorted(root.rglob('*'),key=lambda p:p.relative_to(root).as_posix()):
 if p.is_file():
  b=p.read_bytes();files.append({'path':p.relative_to(root).as_posix(),'sha256':hashlib.sha256(b).hexdigest(),'size':len(b)})
byPath={f['path']:f for f in files}
resources=[[f['path'],f['sha256']] for f in files if f['path'].startswith('data/')]
manifest={'schema':1,'variant':variant,'version':'8.6.5','upstream':{'repository':'MeridianOXC/OpenXcom','commit':'668880bb756852f0734cfe92e438e400080a2f4d'},
 'platformBuild':{'commit':os.environ['OXCE_PLATFORM_COMMIT'],'adapter':'sdl12-static-native-sdl2-asyncify-charconv','emscripten':'4.0.10','gameplayChanges':False},
 'factory':'openxcom.mjs','wasm':'openxcom.wasm','factorySha256':byPath['openxcom.mjs']['sha256'],'wasmSha256':byPath['openxcom.wasm']['sha256'],
 'resourceTreeSha256':hashlib.sha256(json.dumps(resources,separators=(',',':'),ensure_ascii=False).encode()).hexdigest(),
 'resourceTreeAlgorithm':'sha256-json-sorted-posix-path-and-sha256-pairs',
 'files':files,'exports':['FS','callMain','ENV'],'lifecycle':{'noInitialRun':True,'exitRuntime':True,'completion':'onExit or onAbort; initial Asyncify callMain return is not completion'},
 'codecs':{'nativeMixer':['wav','ogg','timidity-midi-requires-instruments'],'engineOwned':['adlib'],'notEnabled':['mp3','flac','mod','native-midi','external-music-command']},
 'imageCodecs':{'enabled':['bmp','gif','jpg','lbm','pcx','png','pnm','tga','xcf','xpm','xv'],'notEnabled':['tiff','webp']},
 'numericSerialization':{'writer':'Existing libc++ std::to_chars shortest-roundtrip path','reader':'Existing bundled fast_float','platformFeatureDetection':'Pinned Emscripten/libc++ availability check'},
 'qualification':{'compile':'PASS','browserEngine':'NOT_RUN','completeGame':'NOT_QUALIFIED'}}
# Dual-build packages carry a second, JSPI-compiled bundle next to the
# historical Asyncify one. The top-level factory/wasm pair always names the
# Asyncify fallback; 'bundles' describes both bundles explicitly, and a
# half-staged JSPI pair fails packaging instead of shipping silently.
jspi_present=['openxcom-jspi.mjs' in byPath,'openxcom-jspi.wasm' in byPath]
if any(jspi_present):
 assert all(jspi_present),'incomplete JSPI bundle in engine package'
 manifest['bundles']=[
  {'id':'asyncify','asyncModel':'asyncify','adapter':'sdl12-static-native-sdl2-asyncify-charconv','factory':'openxcom.mjs','wasm':'openxcom.wasm','factorySha256':byPath['openxcom.mjs']['sha256'],'wasmSha256':byPath['openxcom.wasm']['sha256'],'completion':'onExit or onAbort; initial Asyncify callMain return is not completion'},
  {'id':'jspi','asyncModel':'jspi','adapter':'sdl12-static-native-sdl2-jspi-charconv','factory':'openxcom-jspi.mjs','wasm':'openxcom-jspi.wasm','factorySha256':byPath['openxcom-jspi.mjs']['sha256'],'wasmSha256':byPath['openxcom-jspi.wasm']['sha256'],'completion':'onExit or onAbort; the JSPI callMain promise resolution is not completion'}]
if variant=='modlab':manifest['instrumentation']=json.loads((root/'modlab-overlay.json').read_text())
(root/'runtime-engine.json').write_text(json.dumps(manifest,indent=2)+'\n')
(evidence/'runtime-engine.json').write_text(json.dumps(manifest,indent=2)+'\n')
