#!/usr/bin/env python3
"""Verify and extract the two exact retained public Cedar candidates."""
import hashlib
import json
import pathlib
import stat
import sys
import zipfile

PINS = {
    "r0": ("e96752130f04f750ca4770caaa166d2e6a77549be391895966c51131f6f1a9d4", 1870),
    "r1": ("e34a418c9dd4258774c9c671030ebca4406ae8d268ba86624e621404c8a048d0", 1871),
}
sha = lambda b: hashlib.sha256(b).hexdigest()

def unpack(label, archive, root):
    root = pathlib.Path(root)
    expected, count = PINS[label]
    assert sha(pathlib.Path(archive).read_bytes()) == expected, label
    root.mkdir()
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        assert len(names) == len(set(names)) == count + 2
        assert sum(i.file_size for i in z.infolist()) <= 256 * 1024 * 1024
        for info in z.infolist():
            p = pathlib.PurePosixPath(info.filename)
            assert not p.is_absolute() and ".." not in p.parts
            assert "\\" not in info.filename and not stat.S_ISLNK(info.external_attr >> 16)
        assert z.testzip() is None
        index = json.loads(z.read("precache.json"))
        assert index["format"] == "oxce-workshop/precache/v1"
        assert len(index["files"]) == count
        paths = {f["url"] for f in index["files"]}
        assert len(paths) == count and paths | {"precache.json", "sw.js"} == set(names)
        for f in index["files"]:
            data = z.read(f["url"])
            assert len(data) == f["size"] and sha(data) == f["sha256"], f["url"]
        z.extractall(root)
    print(json.dumps({"input": label, "zipSha256": expected,
                      "release": index["release"], "indexedFiles": count,
                      "verified": True}))

if __name__ == "__main__":
    unpack(*sys.argv[1:])
