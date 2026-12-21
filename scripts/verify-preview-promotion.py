#!/usr/bin/env python3
"""Bind a downloaded, verified stage to its source-build receipt."""
import argparse
import hashlib
import json
from pathlib import Path
import re


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify(stage, receipt, commit):
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Invalid source commit")
    data = json.loads(receipt.read_text(encoding="utf-8"))
    if data["format"] != "oxce-mod-studio/source-build-receipt/v1":
        raise ValueError("Unexpected receipt format")
    game = data["inputs"]["game"]
    if game["repository"] != "SemperSupra/oxce-mod-studio" or game["commit"] != commit:
        raise ValueError("Receipt does not match the source build")
    if data["deployment"] != "NOT_DEPLOYED":
        raise ValueError("Unexpected deployment claim")
    for path, key in [("preview-inventory.json", "inventorySha256"),
                      ("preview/release.json", "releaseSha256")]:
        if digest(stage / path) != data["stage"][key]:
            raise ValueError(f"Receipt mismatch: {path}")
    return data["stage"]["inventorySha256"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", type=Path)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("commit")
    args = parser.parse_args()
    print(json.dumps({"inventorySha256": verify(args.stage, args.receipt, args.commit)}))
