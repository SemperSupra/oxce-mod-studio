#!/usr/bin/env python3
"""Public original-only diagnostic: same engine and game, two CATs as sole data delta."""
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import struct
import subprocess
import sys
import wave
import zipfile

ROOT=Path(".out").resolve()
OUT=ROOT/"audio-evidence"
OUT.mkdir(exist_ok=True)
ENGINE=sys.argv[1]
PINS={
    "stock":("fdb113e41fb8ac1560bd05d4590d51ef07fbf3380ce0aa8cde6141dcc9a334f1","bbcc0ac3bbc0dbc1758e841cdacec1b731f4fa69196273746573ae0d16efe079"),
    "modlab":("e0181a8b788c53b29ea6e7fbbafa92181d6197813dee3b3701fafe7a9f8f86c5","5af298b9a321d4008a90ca0c3882561409b7c6550994b796a1d0d344c776de71")
}
GAME="328ebabd0324c850c1e9d65a68dd3f5d9f95729d6acc56c020dd00d37a83a501"
CAT_NAMES={"SAMPLE.CAT":16,"SAMPLE2.CAT":40}

def need(ok,msg):
    if not ok: raise ValueError(msg)
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def manifest(p):
    return {f.relative_to(p).as_posix():sha(f) for f in sorted(p.rglob("*")) if f.is_file()}

def verify_cat(path,count):
    b=path.read_bytes()
    need(struct.unpack_from("<I",b)[0]==count*8,"wrong CAT record count")
    entries=[struct.unpack_from("<II",b,8*i) for i in range(count)]
    names=set()
    for i,(off,length) in enumerate(entries):
        end=entries[i+1][0] if i+1<count else len(b)
        need(count*8<=off<end<=len(b),"bad CAT offsets")
        n=b[off]
        name=b[off+1:off+1+n].decode("ascii")
        need(n>0 and name not in names,"bad CAT name")
        names.add(name)
        w=b[off+1+n:end]
        need(len(w)==length and len(w)>=44 and w[:4]==b"RIFF" and w[8:12]==b"WAVE","bad CAT WAV span")
        need(struct.unpack_from("<I",w,4)[0]+8==len(w),"bad RIFF size")
        with wave.open(io.BytesIO(w),"rb") as f:
            need((f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,22050),"bad PCM format")
            need(f.getnframes()>0 and len(f.readframes(f.getnframes()))==f.getnframes()*2,"bad PCM frame count")
    return {"records":count,"sha256":sha(path),"bytes":len(b)}

def main():
    binary=ROOT/"engine/openxcom"
    archive=ROOT/"engine/corresponding-source.tar.gz"
    game=ROOT/"game/signal-frontier-source.zip"
    need((sha(binary),sha(archive))==PINS[ENGINE],"engine identity mismatch")
    need(sha(game)==GAME,"game identity mismatch")
    report=json.loads((ROOT/"game/pipeline-receipt.json").read_text())
    need(report["missionSourceGate"]=="BLOCKED" and report["nativeGameplay"]=="NOT_RUN","unexpected game status")
    binary.chmod(0o755)
    base=ROOT/"profile-base"
    base.mkdir()
    with zipfile.ZipFile(game) as z:
        need(len(z.infolist())==88 and len(set(z.namelist()))==88 and z.testzip() is None,"bad original package")
        for m in z.infolist():
            p=PurePosixPath(m.filename)
            need(not p.is_absolute() and ".." not in p.parts and not stat.S_ISLNK(m.external_attr>>16),"unsafe member")
            need(m.filename.startswith(("data/SF_ORIGINAL/","user/mods/signal-frontier/")),"unexpected game member")
        z.extractall(base)
    public=ROOT/"public-data"
    public.mkdir()
    subprocess.run(["tar","-xzf",str(archive),"-C",str(public),"OpenXcom/bin/common","OpenXcom/bin/standard"],check=True)
    for sub in ("common","standard"): shutil.copytree(public/"OpenXcom/bin"/sub,base/"data"/sub)
    need(not (base/"data/UFO").exists() and not (base/"data/TFTD").exists(),"commercial data present")
    # Reuse existing public synthetic generator at verified Git blob; transfer only its two CAT outputs.
    gen=ROOT/"generator/rdte/oxce-engine-synthetic/generate-legacy.mjs"
    need(subprocess.check_output(["git","hash-object",str(gen)],text=True).strip()=="2cce368d5f81fe43f169b519dbfef7e22239c151","generator mismatch")
    subprocess.run(["node",str(gen),str(ROOT/"generated")],check=True)
    cats={n:verify_cat(ROOT/"generated/SOUND"/n,c) for n,c in CAT_NAMES.items()}
    original=manifest(base/"data")
    result={"classification":"NATIVE_AUDIO_CATALOG_OVERLAY_DIAGNOSTIC_ONLY","engine":ENGINE,"binary_sha256":sha(binary),"game_sha256":sha(game),"catalogs":cats,"variants":{},"missionSourceGate":"BLOCKED","gameplayQualified":False,"audioQualityQualified":False}
    for variant in ("baseline","two_catalogs"):
        p=ROOT/variant
        shutil.copytree(base,p)
        if variant=="two_catalogs":
            for n in CAT_NAMES:
                dest=p/"data/SF_ORIGINAL/SOUND"/n
                need(not dest.exists(),"unexpected prior CAT")
                shutil.copyfile(ROOT/"generated/SOUND"/n,dest)
        before=manifest(p/"data")
        added=sorted(set(before)-set(original))
        expected=sorted("SF_ORIGINAL/SOUND/"+n for n in CAT_NAMES) if variant=="two_catalogs" else []
        need(added==expected and all(before[k]==v for k,v in original.items()),"uncontrolled data delta")
        (p/"config").mkdir()
        (p/"home").mkdir()
        (p/"config/options.cfg").write_text("mods:\n  - id: signal-frontier\n    active: true\noptions:\n  mute: false\n  playIntro: false\n  lazyLoadResources: true\n")
        dst=OUT/variant
        dst.mkdir()
        (dst/"before.json").write_text(json.dumps(before,sort_keys=True,indent=2))
        env=dict(os.environ,HOME=str(p/"home"),SDL_AUDIODRIVER="dummy",OUT=str(dst))
        for name in ("OXCE_VALIDATE_RULESETS","OXCE_COMPILE_TRACE","OXCE_CORRELATION_ID"):env.pop(name,None)
        command=["timeout","--kill-after=5s","22s","xvfb-run","-a","bash","-c",'"$@" > "$OUT/startup.log" 2>&1 & pid=$!; sleep 6; import -display "$DISPLAY" -window root "$OUT/startup.png" || true; wait "$pid"',"bash",str(binary),"-data",str(p/"data"),"-user",str(p/"user"),"-config",str(p/"config")]
        rc=subprocess.run(command,env=env).returncode
        logs=list(p.rglob("openxcom.log"))
        if logs: shutil.copyfile(logs[0],dst/"openxcom.log")
        log="\n".join(f.read_text(errors="replace") for f in (dst/"startup.log",dst/"openxcom.log") if f.exists())
        # Prefer engine log for counts, avoid counting duplicated stdout twice.
        primary=(dst/"openxcom.log").read_text(errors="replace") if (dst/"openxcom.log").exists() else log
        errors=[l for l in primary.splitlines() if "[ERROR]" in l or "[FATAL]" in l]
        after=manifest(p/"data")
        (dst/"after.json").write_text(json.dumps(after,sort_keys=True,indent=2))
        result["variants"][variant]={"exit":rc,"startup": "OpenXcom started successfully!" in log,"errors":errors,"immutable_data":before==after,"added":added,"screen_sha256":sha(dst/"startup.png") if (dst/"startup.png").exists() else None}
        (OUT/"verdict.json").write_text(json.dumps(result,indent=2)+"\n")
    a,b=result["variants"]["baseline"],result["variants"]["two_catalogs"]
    result["observed_audio_correction"]=a["startup"] and any("GEO.CAT not found" in l for l in a["errors"]) and any("BATTLE.CAT not found" in l for l in a["errors"]) and b["startup"] and not b["errors"] and a["immutable_data"] and b["immutable_data"]
    (OUT/"verdict.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result))
    if not result["observed_audio_correction"]: raise SystemExit(3)
if __name__=="__main__":main()
