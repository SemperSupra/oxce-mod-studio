#!/usr/bin/env python3
"""Capture actual generated Ninja link command; never relabel an old binary."""
import hashlib
import json
import pathlib
import re
import shlex
import subprocess
import sys
build,out,compiler=sys.argv[1:]
def capture(cmd): return subprocess.check_output(cmd,text=True)
commands=capture(["ninja","-C",build,"-t","commands","bin/openxcom.mjs"])
pathlib.Path(out,"ninja-commands.txt").write_text(commands)
links=[]
for line in commands.splitlines():
    args=shlex.split(line)
    if "-o" in args and args[args.index("-o")+1]=="bin/openxcom.mjs":
        links.append((line,args))
assert len(links)==1, "Expected one generated real OXCE link command"
line,args=links[0]
settings={}
for a in args:
    if re.fullmatch(r"-s[A-Z][A-Z0-9_]*=.*", a):
        key,value=a[2:].split("=",1)
        if key in settings: assert settings[key]==value,key
        settings[key]=value
expected={"ASYNCIFY":"1","ASYNCIFY_STACK_SIZE":"524288","INITIAL_MEMORY":"268435456",
          "STACK_SIZE":"5242880","MODULARIZE":"1","EXPORT_ES6":"1",
          "EXPORT_NAME":"createOpenXcom","EXIT_RUNTIME":"1","ASSERTIONS":"1"}
for k,v in expected.items(): assert settings.get(k)==v,(k,settings.get(k))
exports=settings["EXPORTED_RUNTIME_METHODS"]
# Ninja shell quoting can preserve the JSON quotes or emit a comma-delimited
# bracket list. Record the original command, check its exact intended members.
assert exports.startswith("[") and exports.endswith("]")
assert [x.strip().strip("\"'") for x in exports[1:-1].split(",")]==["FS","callMain","ENV"]
assert "-O2" in args
assert not any(settings.get(k,"0")!="0" for k in ("MAIN_MODULE","SIDE_MODULE","SPLIT_MODULE","ALLOW_MEMORY_GROWTH","USE_PTHREADS"))
assert "-pthread" not in args and "-flto" not in args
version=capture([compiler,"--version"])
assert "4.0.10" in version
receipt={"scope":"ACTUAL_PINNED_OXCE_CMAKE_NINJA_GENERATED_LINK_COMMAND",
         "compilerVersion":version,"linkCommandSha256":hashlib.sha256(line.encode()).hexdigest(),
         "observedExplicitSettings":settings,"optimizationFlagPresent":"-O2",
         "actualFullLinkExecuted":False,"retainedBinaryReattributed":False,
         "fullFeatureInventory":"unknown","consumerAdmission":"unchanged"}
pathlib.Path(out,"producer-capture.json").write_text(json.dumps(receipt,indent=2)+"\n")
print(json.dumps(receipt))
