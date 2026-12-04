#!/usr/bin/env python3
"""Capture actual stock SDL mixer output at a disposable PulseAudio monitor."""
import hashlib,json,os,signal,subprocess,sys,time,wave
from pathlib import Path
import numpy as np
import yaml
engine,profile,out=map(Path,sys.argv[1:4]);case=sys.argv[4]
out.mkdir(parents=True,exist_ok=True)
def sh(*a):return subprocess.check_output(a,text=True).strip()
def snap(name):subprocess.run(["import","-window","root",str(out/(name+".png"))],check=True)
def data_manifest():
    return {f.relative_to(profile/"data").as_posix():hashlib.sha256(f.read_bytes()).hexdigest() for f in (profile/"data").rglob("*") if f.is_file()}
before=data_manifest()
env=dict(os.environ,HOME=str(profile/"home"),XDG_CONFIG_HOME=str(profile/"config"),
         SDL_AUDIODRIVER="pulse",SDL_VIDEO_WINDOW_POS="center",PULSE_SINK="oxce_qa")
env.pop("OXCE_VALIDATE_RULESETS",None);env.pop("OXCE_COMPILE_TRACE",None)
log=(out/"stdout.log").open("wb");proc=subprocess.Popen([str(engine),"-data",str(profile/"data"),"-user",str(profile/"user"),"-config",str(profile/"config")],env=env,stdout=log,stderr=subprocess.STDOUT)
def alive():assert proc.poll() is None,"stock process exited"
def click(x,y):alive();subprocess.run(["xdotool","mousemove",str(x),str(y),"click","1"],check=True);time.sleep(2)
def capture(name,secs,action=None):
    raw=out/(name+".raw")
    with raw.open("wb") as stream:
        rec=subprocess.Popen(["parec","--device=oxce_qa.monitor","--raw","--format=s16le","--rate=22050","--channels=2"],stdout=stream,stderr=subprocess.DEVNULL)
        try:
            time.sleep(.6)
            if action:action()
            time.sleep(secs)
        finally:
            rec.terminate();rec.wait(timeout=5)
    b=raw.read_bytes();assert len(b)%4==0 and len(b)>=int(secs*22050*4*.8),"capture too short"
    with wave.open(str(out/(name+".wav")),"wb") as w:
        w.setnchannels(2);w.setsampwidth(2);w.setframerate(22050);w.writeframes(b)
    raw.unlink()
    return np.frombuffer(b,dtype="<i2").astype(float).reshape(-1,2)
def corr(x,y):
    # Normalized full-template correlation. Capture and source share nominal 22050 Hz.
    n=len(y);x=x.mean(axis=1)
    if len(x)<n:return 0.
    m=1<<(len(x)+n-1).bit_length()
    cross=np.fft.irfft(np.fft.rfft(x,m)*np.fft.rfft(y[::-1],m),m)[n-1:len(x)]
    sumsq=np.concatenate(([0.],np.cumsum(x*x)));energy=sumsq[n:]-sumsq[:-n]
    den=np.sqrt(np.maximum(energy,1.)*np.sum(y*y))
    return float(np.max(np.abs(cross)/den))
try:
    for _ in range(60):
        alive()
        if any("OpenXcom started successfully!" in p.read_text(errors="replace") for p in (profile/"user").rglob("openxcom.log")):break
        time.sleep(.5)
    else:raise RuntimeError("native startup marker absent")
    time.sleep(2);snap("menu")
    assert sh("xdotool","getdisplaygeometry")=="640 400"
    # Same actual UI path as the previously qualified stock strategic probe.
    click(220,200);click(320,82);click(238,344);click(320,205)
    subprocess.run(["xdotool","type","--clearmodifiers","--delay","70","RDTE Outpost"],check=True)
    subprocess.run(["xdotool","key","Return"],check=True);time.sleep(2);snap("geoscape")
    subprocess.run(["xdotool","key","F5"],check=True)
    for _ in range(20):
        saves=list((profile/"user").rglob("_quick_.asav"))
        if saves:break
        time.sleep(.5)
    assert len(saves)==1
    docs=list(yaml.safe_load_all(saves[0].read_text()))
    game=next(d for d in docs if isinstance(d,dict) and isinstance(d.get("bases"),list))
    bases=game["bases"]
    (out/"save-state.json").write_text(json.dumps({"base_count":len(bases),"names":[b.get("name") for b in bases],"positions":[[b.get("lon"),b.get("lat")] for b in bases]},indent=2)+"\n")
    assert len(bases)==1 and bases[0]["name"]=="RDTE Outpost", "native base identity differs from established UI fixture"
    assert abs(bases[0]["lat"])<.08 and .25<bases[0]["lon"]<.5,"native base position differs"
    inputs=sh("pactl","list","short","sink-inputs")
    (out/"sink-inputs.txt").write_text(inputs+"\n")
    # Music only, no user input during the window.
    x=capture("geoscape-mix",5)
    with wave.open(str(profile/"data/SF_ORIGINAL/SOUND/gmgeo1.wav"),"rb") as f:
        y=np.frombuffer(f.readframes(f.getnframes()),dtype="<i2").astype(float)
    peak=float(np.max(np.abs(x))/32768);rms=float(np.sqrt(np.mean(x*x))/32768);match=corr(x,y)
    result={"schema":1,"case":case,"evidenceClass":"ACTUAL_STOCK_DIGITAL_MIX_CAPTURE",
            "source_track":"gmgeo1.wav","source_sha256":hashlib.sha256((profile/"data/SF_ORIGINAL/SOUND/gmgeo1.wav").read_bytes()).hexdigest(),
            "frames":len(x),"peak":peak,"rms":rms,"normalized_template_correlation":match,
            "sink_input_observed":bool(inputs),"data_unchanged":before==data_manifest(),"stock_save_verified":True,
            "full_scale_samples":int(np.count_nonzero((x==-32768)|(x==32767))),"physical_speaker":"NOT_RUN","listeningAcceptance":"NOT_RUN"}
    (out/"runtime-receipt.json").write_text(json.dumps(result,indent=2)+"\n")
    assert result["data_unchanged"] and result["full_scale_samples"]==0
    if case=="zero-volume":assert peak<=2/32768,"zero-volume control leaked audio"
    else:assert bool(inputs) and rms>.001 and match>.60,"native source-track output not independently identified"
finally:
    try:snap("final")
    except Exception:pass
    if proc.poll() is None:
        proc.terminate()
        try:proc.wait(timeout=5)
        except subprocess.TimeoutExpired:proc.kill();proc.wait()
    log.close()
    for f in (profile/"user").rglob("openxcom.log"):
        (out/"engine.log").write_bytes(f.read_bytes());break
