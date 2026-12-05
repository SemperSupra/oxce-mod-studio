#!/usr/bin/env python3
"""Identify the original GEO.CAT slot 0 waveform in isolated native UI clicks.
The capture is PulseAudio monitor PCM, not source audio substituted for runtime.
This proves one stock button event, not listening quality or all SFX mappings.
"""
import array
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import wave
import io


def pcm(data):
    if len(data) % 2:
        raise ValueError("partial PCM sample")
    result = array.array("h")
    result.frombytes(data)
    if sys.byteorder != "little":
        result.byteswap()
    return result


def cat_zero(cat):
    offset, size = struct.unpack_from("<II", cat)
    if offset != 14*8 or cat[offset] != 0:
        raise ValueError("unexpected source GEO catalog")
    raw = cat[offset+1:offset+1+size]
    if len(raw) != size:
        raise ValueError("truncated source sound")
    with wave.open(io.BytesIO(raw), "rb") as w:
        if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1,2,22050):
            raise ValueError("unexpected source sound profile")
        result = pcm(w.readframes(w.getnframes()))
    if len(result) != 22050*42//1000:
        raise ValueError("unexpected source cue length")
    return raw, result


def compare(samples, source):
    if len(samples) < len(source)+160:
        raise ValueError("short observed interval")
    # Source and capture share sample rate. Match near the strongest observed
    # transient with a bounded +/- 80 sample search to tolerate mixer delay.
    # Require amplitude, normalized waveform agreement and low residual.
    peak_index = max(range(len(samples)), key=lambda i: abs(samples[i]))
    ref_peak = max(range(len(source)), key=lambda i: abs(source[i]))
    energy = sum(x*x for x in source)
    best = None
    for start in range(max(0,peak_index-ref_peak-80),
                       min(len(samples)-len(source),peak_index-ref_peak+80)+1):
        segment = samples[start:start+len(source)]
        e = sum(x*x for x in segment)
        if not e:
            continue
        dot = sum(a*b for a,b in zip(segment,source))
        corr = dot/math.sqrt(e*energy)
        if best is None or corr>best["correlation"]:
            best = {"correlation":corr,"offset_samples":start,
                    "gain":dot/energy,"residual_energy_fraction":max(0,1-corr*corr)}
    peak = max(map(abs,samples),default=0)
    return dict(best or {"correlation":0,"offset_samples":None,"gain":0,
                         "residual_energy_fraction":1},peak=peak)


def self_test(source):
    silence = [0]*2205
    positive = compare(silence+[round(v*.25) for v in source]+silence,source)
    negative = compare(silence+[round(1200*math.sin(2*math.pi*260*i/22050)) for i in range(len(source))]+silence,source)
    zero = compare(silence*3,source)
    assert positive["correlation"]>.99
    assert negative["correlation"]<.5
    assert zero["peak"]==0


def main():
    profile,evidence,mode = Path(sys.argv[1]),Path(sys.argv[2]),sys.argv[3]
    if mode not in ("ui-only","volume-zero"):
        raise ValueError("unexpected mode")
    raw,source = cat_zero((profile/"data/SF_ORIGINAL/SOUND/SAMPLE.CAT").read_bytes())
    self_test(source)
    capture = pcm((evidence/"capture.pcm").read_bytes())
    observed=[]
    prior_end=0
    for line in (evidence/"ui-cue-windows.tsv").read_text().splitlines():
        trial, start, end = map(int,line.split("\t"))
        assert trial==len(observed)+1 and start%2==end%2==0
        start,end=start//2,end//2
        assert prior_end<=start<end<=len(capture)
        assert end-start>=22050
        prior_end=end
        # The recorder was already running; both endpoints refer to observed
        # byte counts in that exact file, not wall-clock estimates.
        result=compare(capture[start:end],source)
        result.update(trial=trial,start_sample=start,end_sample=end)
        if mode=="ui-only":
            result["passed"]=result["correlation"]>=.90 and result["peak"]>100 and result["gain"]>0
        else:
            result["passed"]=result["peak"]<=2
        observed.append(result)
    passed=len(observed)==3 and all(r["passed"] for r in observed)
    receipt={"scope":"NATIVE_STOCK_TEXTBUTTON_GEO_SLOT_0_ONLY",
             "mode":mode,"source_cue_sha256":hashlib.sha256(raw).hexdigest(),
             "oracle_controls":"PASS","trials":observed,
             "event_gate":"PASS" if passed else "FAIL",
             "perceptual_acceptance":"NOT_RUN","other_events":"NOT_RUN"}
    (evidence/"ui-cue-receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
    print(json.dumps(receipt))
    return 0 if passed else 1


if __name__=="__main__":
    sys.exit(main())
