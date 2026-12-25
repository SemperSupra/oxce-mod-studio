#!/usr/bin/env python3
"""Verify the bounded browser VSIX against its actual build inputs.

Source/archive checks only. This is not a license adjudication or release approval.
"""
import argparse
import hashlib
import json
import pathlib
import stat
import zipfile

MAX_ENTRY = 32 * 1024 * 1024
MAX_TOTAL = 64 * 1024 * 1024
EXACT = {
    "[Content_Types].xml",
    "extension.vsixmanifest",
    "extension/package.json",
    "extension/readme.md",
    "extension/dist/extension.js",
    "extension/NOTICE",
    "extension/THIRD_PARTY_NOTICES",
}
LICENSE_NAMES = {"extension/LICENSE", "extension/LICENSE.txt"}

def digest(data):
    return hashlib.sha256(data).hexdigest()

def verify(archive, package):
    with zipfile.ZipFile(archive) as z:
        records = z.infolist()
        names = [e.filename for e in records]
        if len(records) > 16 or len({n.casefold() for n in names}) != len(names):
            raise ValueError("archive contains excess or colliding entries")
        if any(e.is_dir() or e.file_size > MAX_ENTRY or
               stat.S_ISLNK(e.external_attr >> 16) for e in records):
            raise ValueError("unsupported archive entry type or size")
        if sum(e.file_size for e in records) > MAX_TOTAL:
            raise ValueError("archive byte budget exceeded")
        if z.testzip() is not None:
            raise ValueError("archive CRC failure")
        actual = set(names)
        license_entries = actual & LICENSE_NAMES
        expected = EXACT | license_entries
        missing = sorted(EXACT - actual)
        extra = sorted(actual - expected)
        if len(license_entries) != 1 or missing or extra:
            raise ValueError("VSIX boundary mismatch: " + json.dumps(
                {"missing":missing,"extra":extra,"license_count":len(license_entries)}, sort_keys=True))
        pkg = json.loads(z.read("extension/package.json"))
        source = json.loads((package / "package.json").read_bytes())
        for field in ("name", "publisher", "version", "browser", "license"):
            if pkg.get(field) != source.get(field):
                raise ValueError("package metadata mismatch: " + field)
        if pkg.get("license") != "Apache-2.0" or pkg.get("browser") != "./dist/extension.js":
            raise ValueError("unexpected package license or browser entry")
        matched = {}
        for local, entry in [
            ("LICENSE", next(iter(license_entries))),
            ("NOTICE", "extension/NOTICE"),
            ("THIRD_PARTY_NOTICES", "extension/THIRD_PARTY_NOTICES"),
            ("dist/extension.js", "extension/dist/extension.js"),
        ]:
            expected_bytes = (package / local).read_bytes()
            actual_bytes = z.read(entry)
            if not expected_bytes or actual_bytes != expected_bytes:
                raise ValueError("archived bytes differ from package input: " + local)
            matched[local] = digest(actual_bytes)
        return {"schema":1,"status":"pass","scope":"VSIX_CONTENT_AND_BUILD_INPUTS_ONLY",
                "archive_sha256":digest(archive.read_bytes()),"entries":sorted(names),
                "matched_sha256":matched,"release_authorized":False}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=pathlib.Path)
    parser.add_argument("package", type=pathlib.Path)
    args = parser.parse_args()
    try:
        print(json.dumps(verify(args.archive,args.package), indent=2, sort_keys=True))
    except (OSError,ValueError,RuntimeError,zipfile.BadZipFile) as exc:
        print(json.dumps({"schema":1,"status":"refused","reason":str(exc)}))
        return 2
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
