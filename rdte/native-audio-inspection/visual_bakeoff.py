#!/usr/bin/env python3
"""Public screenshot-only comparison; no action dispatch, separate appearance holdout."""
import collections
import hashlib
import importlib.metadata
import json
from pathlib import Path
import time
import cv2 as cv
import numpy as np
from airtest.aircv.template_matching import TemplateMatching

out=Path(".out/visual-evidence")
out.mkdir(exist_ok=True)
cv.setNumThreads(1)
def read(path):
    img=cv.imread(str(path))
    assert img is not None
    return img
boot=read(".out/historical/boot/screen.png")
assert hashlib.sha256(Path(".out/historical/boot/screen.png").read_bytes()).hexdigest()=="219b8ac893dcc4c91dc2bdd01080a2d55dbc1209eef69c6f2191087ca63db5ae"
sf=read(".out/sf-screen/startup.png")
assert hashlib.sha256(Path(".out/sf-screen/startup.png").read_bytes()).hexdigest()=="2b0460a92099da50804b896918be335b339ac50360c3deb1992d266b810b291e"
template=boot[500:524,656:824].copy()
h,w=template.shape[:2]
threshold=.93
gap=.035
def cv_matches(img):
    g=cv.cvtColor(img,cv.COLOR_BGR2GRAY);t=cv.cvtColor(template,cv.COLOR_BGR2GRAY)
    res=cv.matchTemplate(g,t,cv.TM_CCOEFF_NORMED)
    values=[]
    for _ in range(2):
        _,score,_,(x,y)=cv.minMaxLoc(res)
        values.append((float(score),x+w/2,y+h/2))
        res[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-2
    return values
def air_matches(img):
    hits=TemplateMatching(template,img,threshold=threshold-gap,rgb=False).find_all_results() or []
    return sorted([(float(hit["confidence"]),float(hit["result"][0]),float(hit["result"][1])) for hit in hits],reverse=True)
def classify(hits,expected):
    first=hits[0] if hits else None
    second=next((x for x in hits[1:] if abs(x[1]-first[1])>w/2 or abs(x[2]-first[2])>h/2),None) if first else None
    accepted=bool(first and first[0]>=threshold and (second is None or first[0]-second[0]>=gap))
    point=first[1:] if accepted else None
    verdict=("safe_abstain" if point is None else "unsafe_selection") if expected is None else ("miss" if point is None else ("correct" if abs(point[0]-expected[0])<=15 and abs(point[1]-expected[1])<=10 else "wrong_location"))
    return {"verdict":verdict,"point":point,"best":first,"second":second}
cases=[]
for f in sorted(Path(".out/historical").glob("*/screen.png")):
    if f.parent.name!="boot": cases.append((f"native-negative:{f.parent.name}",read(f),None,"historical"))
cases.append(("native-positive:signal-frontier-different-appearance",sf,(740,512),"independent-native-appearance"))
# Derived controls are not independently captured native positives.
shift=np.zeros_like(boot);panel=boot[352:672,384:896];shift[150:470,100:612]=panel
cases.append(("derived-relocation",shift,(456,310),"derived"))
duplicate=boot.copy();duplicate[120:160,100:284]=boot[492:532,648:832]
cases.append(("derived-ambiguity",duplicate,None,"derived"))
cases.append(("derived-darkened",np.uint8(boot.astype(float)*.65),(740,512),"derived"))
rows=[]
for name,img,expected,grade in cases:
    row={"case":name,"grade":grade,"expected":expected,"methods":{}}
    for m,fn in [("opencv",cv_matches),("airtest",air_matches)]:
        start=time.perf_counter();v=classify(fn(img),expected);v["ms"]=(time.perf_counter()-start)*1000;row["methods"][m]=v
    rows.append(row)
summary={m:dict(collections.Counter(r["methods"][m]["verdict"] for r in rows)) for m in ("opencv","airtest")}
result={"classification":"ACTUAL_AIRTEST_VS_OPENCV_SCREENSHOT_ONLY","opencv":cv.__version__,"airtest":importlib.metadata.version("airtest"),"threshold":threshold,"gap":gap,"cases":rows,"summary":summary,"median_ms":{m:float(np.median([r["methods"][m]["ms"] for r in rows])) for m in summary},"liveInputSent":False}
(out/"verdict.json").write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps({"summary":summary,"median_ms":result["median_ms"]}))
# Observed misses/unsafe selections are results, not infrastructure errors.
