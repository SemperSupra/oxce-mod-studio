"""Materialize only the pinned public Cedar fixture for the isolated server."""
import hashlib
import re
import stat
import sys
import zipfile
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ARCHIVE = Path(sys.argv[2])
VERIFIER = HERE / "fixed-verifier.js"


def build(destination):
    assert hashlib.sha256(ARCHIVE.read_bytes()).hexdigest() == "7c036980fe3b41a4c6175b8e7fa42901fe3b6d6aa2dd3a84d6ccd29752270ea7"
    source = VERIFIER.read_text(encoding="utf-8")
    assert hashlib.sha256(source.encode()).hexdigest() == "f8602730e2d19cb21faae43a43e17481e06a1fcfc60ed4906c305a108a978ba7"
    source, _ = source.split("  const root = await bootstrap();", 1)

    def replace(old, new):
        nonlocal source
        assert source.count(old) == 1, old
        source = source.replace(old, new, 1)

    replace("async function qualify(input)", "function createVerifier(read)")
    replace("  const read = path => bytes(input[path]);\n", "")
    replace("next = parse(read('metadata/2.root.json'))", "next")
    replace("    const rootBytes = read('bootstrap/1.root.json');", "    const rootBytes = await read('bootstrap/1.root.json');\n    next ??= parse(await read('metadata/2.root.json'));")
    replace("parse(read('stages/' + sequence + '/timestamp.json'))", "parse(await read('stages/' + sequence + '/timestamp.json'))")
    replace("overrides.snapshot ?? read('metadata/'", "overrides.snapshot ?? await read('metadata/'")
    replace("await bound(read('metadata/'", "await bound(await read('metadata/'")
    replace("overrides.target ?? read('targets/cabins/'", "overrides.target ?? await read('targets/cabins/'")
    replace("targetSha256: targetRef.hashes.sha256 };",
            "targetSha256: targetRef.hashes.sha256, blueprintSha256: target.blueprintSha256, expires: signedTimestamp.expires };")
    source += "  return {bootstrap, verify, parse, bound, sha};\n}\n"
    roles = re.compile(r"(?:bootstrap/1.root|metadata/[12].root|metadata/[123].(?:snapshot|targets)|stages/[123]/timestamp|targets/cabins/[a-f0-9]{64}.stable)\.json")
    destination.mkdir(parents=False, exist_ok=True)
    with zipfile.ZipFile(ARCHIVE) as archive:
        entries = archive.infolist()
        assert len(entries) == len({item.filename for item in entries}) == 50
        role_count = 0
        for item in entries:
            path = PurePosixPath(item.filename)
            assert not path.is_absolute() and ".." not in path.parts
            assert "\\" not in item.filename and ":" not in item.filename
            assert not item.is_dir() and not stat.S_ISLNK(item.external_attr >> 16)
            is_role = bool(roles.fullmatch(item.filename))
            if not (is_role or path.parts[:2] in (("cabins", "v1"), ("cabins", "v2"))):
                continue
            role_count += is_role
            output = destination.joinpath(*path.parts)
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_bytes(archive.read(item))
        assert role_count == 15
    (destination / "verify.js").write_text(source, encoding="utf-8")
    for name in ("app.js", "server.cjs"):
        (destination / name).write_bytes((HERE / name).read_bytes())


if __name__ == "__main__":
    build(Path(sys.argv[1]))
