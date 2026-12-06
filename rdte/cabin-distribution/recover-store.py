#!/usr/bin/env python3
"""Verify the exact retained PR71 store ZIP and its pinned generated Blueprint."""
import hashlib
import json
import pathlib
import re
import stat
import sys
import zipfile

archive,root=map(pathlib.Path,sys.argv[1:])
sha=lambda b:hashlib.sha256(b).hexdigest()
archive_pin="24d8ad0c9aa8226fb9d82d76e135fdcfbd9a81309f0ce5ad0b62d24d94000dda"
blueprint_pin="d48dc47894b5a15a3e113399b9267dff266362117097fa932625045d3ceff4ce"
assert sha(archive.read_bytes())==archive_pin,"Unexpected retained store ZIP"
with zipfile.ZipFile(archive) as z:
    names=z.namelist()
    assert len(names)==len(set(names))==1011
    assert sum(i.file_size for i in z.infolist())<=256*1024*1024
    for i in z.infolist():
        assert i.filename=="blueprint.json" or re.fullmatch(r"store/objects/[0-9a-f]{64}",i.filename),i.filename
        assert not stat.S_ISLNK(i.external_attr>>16)
    raw=z.read("blueprint.json");assert sha(raw)==blueprint_pin
    bp=json.loads(raw);assert len(bp["artifacts"])==1873
    objects={}
    for f in bp["artifacts"]:
        assert re.fullmatch(r"[0-9a-f]{64}",f["sha256"])
        assert objects.setdefault(f["sha256"],f["size"])==f["size"]
    assert len(objects)==1010 and sum(objects.values())==180826385
    assert set(names)=={"blueprint.json"}|{"store/objects/"+h for h in objects}
    assert z.testzip() is None
    root.mkdir();(root/"store"/"objects").mkdir(parents=True)
    (root/"blueprint.json").write_bytes(raw)
    for h,size in objects.items():
        name="store/objects/"+h
        data=z.read(name);assert len(data)==size and sha(data)==h,name
        (root/name).write_bytes(data)
print(json.dumps({"archiveSha256":archive_pin,"blueprintSha256":blueprint_pin,"objects":len(objects),
                  "paths":len(bp["artifacts"]),"verifiedBytes":sum(objects.values()),"siteMaterialized":False}))
