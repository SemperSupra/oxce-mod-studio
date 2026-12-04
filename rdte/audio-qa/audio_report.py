#!/usr/bin/env python3
"""Measure actual original-only PCM. Engineering observations, not listening scores."""
import hashlib,io,json,math,struct,sys,wave,zipfile
from pathlib import Path
import numpy as np
EXPECTED="27bca952e7f493d8672c98dcb6a2eccbbd3ed4c3dbf80d38786e78ebbfec75d9"
PITCH={"gmgeo1.wav":196,"gminter.wav":277,"gmtactic1.wav":147,"gmenbase.wav":220}
def sha(b):return hashlib.sha256(b).hexdigest()
def pcm(b):
    assert b[:4]==b"RIFF" and b[8:12]==b"WAVE" and struct.unpack_from("<I",b,4)[0]+8==len(b)
    with wave.open(io.BytesIO(b),"rb") as f:
        assert (f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,22050)
        n=f.getnframes();raw=f.readframes(n);assert n>0 and len(raw)==n*2
    return np.frombuffer(raw,dtype="<i2").astype(np.int32)
def measure(b):
    x=pcm(b);p=x.astype(float)/32768.0
    peak=float(np.max(np.abs(p)));rms=float(np.sqrt(np.mean(p*p)))
    db=lambda v:20*math.log10(v) if v else None
    return {"sha256":sha(b),"frames":len(x),"seconds":len(x)/22050,"peak_dbfs":db(peak),
        "rms_dbfs":db(rms),"mean":float(p.mean()),"full_scale_samples":int(np.count_nonzero((x==-32768)|(x==32767))),
        "first":int(x[0]),"last":int(x[-1]),"max_step":int(np.max(np.abs(np.diff(x))))}
def boundaries(b,hz):
    x=pcm(b);assert len(x)==44100
    limit=math.ceil(6000*(0.7*2*math.pi*hz*1.5/22050+0.3*math.pi*hz/22050+9/22050))+2
    jumps=[int(x[i]-x[i-1]) for i in [(k*22050+3)//4 for k in range(1,8)]]
    return {"limit":limit,"steps":jumps,"violations":sum(abs(j)>limit for j in jumps),
        "all_sample_bound_violations":int(np.count_nonzero(np.abs(np.diff(x))>limit))}
def cat_records(b):
    count=struct.unpack_from("<I",b)[0]//8
    assert 0<count<=4096 and struct.unpack_from("<I",b)[0]==count*8
    for i in range(count):
        off,n=struct.unpack_from("<II",b,8*i)
        end=struct.unpack_from("<I",b,8*(i+1))[0] if i+1<count else len(b)
        assert count*8<=off<end<=len(b)
        start=off+1+b[off];assert start+n==end
        yield i,b[start:end]
def main():
    stage,rendered,out=map(Path,sys.argv[1:]);raw=stage.read_bytes();assert sha(raw)==EXPECTED
    out.mkdir(parents=True,exist_ok=True)
    results={"schema":1,"evidenceClass":"ACTUAL_PCM_SOURCE_ANALYSIS","package_sha256":sha(raw),"music":{},"catalogs":{},
             "nativePlayback":"SEPARATE","listeningAcceptance":"NOT_RUN"}
    hashes=set()
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        assert len(z.infolist())==95 and z.testzip() is None
        for n in z.namelist():
            if n.endswith(".CAT"):
                records=[]
                for i,b in cat_records(z.read(n)):
                    m=measure(b);m["index"]=i
                    assert m["frames"]>0 and m["peak_dbfs"] is not None
                    assert m["full_scale_samples"]==0 and abs(m["first"])<=2 and abs(m["last"])<=2
                    records.append(m);hashes.add(m["sha256"])
                results["catalogs"][Path(n).name]={"records":records,"sha256":sha(z.read(n))}
            elif n.endswith(".wav"):
                name=Path(n).name;hz=PITCH[name];b=z.read(n);old=(rendered/"baseline"/name).read_bytes();new=(rendered/"corrected"/name).read_bytes()
                assert b==old,"baseline generator does not reproduce original stage"
                a=boundaries(old,hz);c=boundaries(new,hz);m=measure(new)
                assert a["violations"]>0 and c["all_sample_bound_violations"]==0
                assert len(new)==len(old) and m["full_scale_samples"]==0 and abs(m["first"])<=2 and abs(m["last"])<=2
                results["music"][name]={"baseline":measure(old),"corrected":m,"baseline_transitions":a,"corrected_transitions":c}
    assert sorted(len(v["records"]) for v in results["catalogs"].values())==[14,40]
    assert len(hashes)==54 and len(results["music"])==4
    results["baseline_excessive_transitions"]=sum(x["baseline_transitions"]["violations"] for x in results["music"].values())
    results["corrected_excessive_transitions"]=sum(x["corrected_transitions"]["violations"] for x in results["music"].values())
    assert results["baseline_excessive_transitions"]==22 and results["corrected_excessive_transitions"]==0
    results["critique"]={"source_root_cause":"absolute-time oscillator phase reset at pitch transitions",
       "mitigation":"integrated phase preserves instantaneous pitch schedule and envelope",
       "design_limitations":["2-second tonal placeholders, not composed soundtrack","54 short tonal cues, not final event/material sound design","no subjective listening or tactile/audio accessibility acceptance"]}
    (out/"audio-source-receipt.json").write_text(json.dumps(results,indent=2,sort_keys=True)+"\n")
    print("54 distinct catalog PCM records; music transitions RED 22/28 BLUE 0/28; original source bytes verified")
if __name__=="__main__":main()
