#!/usr/bin/env bash
set -euo pipefail
adapter=$(cd "$(dirname "$0")" && pwd)
work=${1:?ABI working directory};engine=${2:?untouched pinned engine source}
python3 - "$work" <<'PY'
import pathlib,hashlib,json,sys
work=pathlib.Path(sys.argv[1]);root=work/'emsdk/upstream/emscripten'
expected={
 'system/lib/libcxx/include/__charconv/to_chars_floating_point.h':'19e2f18eaab40eb11bcbabcb7ecf570443688942c647eaf801e066cfe0fc0acf',
 'system/lib/libcxx/src/charconv.cpp':'347b5c9eaa719e28554cb911be699afd2ff6dc40d5d0c12eaee9522e830a82d1',
 'system/lib/libcxx/include/version':'e568b7c3cf332c4e8e3a6f9aec956b3c1dd60f6850b45bbbe20d918e9360a84f'}
for path,digest in expected.items():
 actual=hashlib.sha256((root/path).read_bytes()).hexdigest();assert actual==digest,(path,actual)
(work/'evidence/libcxx-charconv-source.json').write_text(json.dumps({'repository':'emscripten-core/emscripten','release':'4.0.10','files':expected},indent=2)+'\n')
PY
mkdir -p "$work/generated/precision-baseline"
cp -a "$engine/libs/rapidyaml/." "$work/generated/precision-baseline/"
python3 "$adapter/adapt-charconv.py" "$engine" "$work/evidence"
flags=(-std=c++17 -O2 -DNDEBUG -fexceptions -sENVIRONMENT=node -sEXIT_RUNTIME=1 -sASSERTIONS=1)
em++ "${flags[@]}" -DPROBE_EXPECT_LOSS=1 -I"$work/generated/precision-baseline" "$adapter/save-precision-probe.cpp" -o "$work/generated/save-precision-baseline.js"
node "$work/generated/save-precision-baseline.js" > "$work/evidence/save-precision-baseline.json"
em++ "${flags[@]}" -I"$engine/libs/rapidyaml" "$adapter/save-precision-probe.cpp" -o "$work/generated/save-precision-fixed.js"
node "$work/generated/save-precision-fixed.js" > "$work/evidence/save-precision-fixed.json"
cat "$work/evidence/save-precision-baseline.json" "$work/evidence/save-precision-fixed.json"
