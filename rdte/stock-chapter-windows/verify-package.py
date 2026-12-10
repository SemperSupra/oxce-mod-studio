from argparse import ArgumentParser
import hashlib
import json
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

FIXTURE = Path(__file__).parent / "input"
ENGINE_ARCHIVE = "e0746025008ccd072ce6b410f0ea4a097a1fc35a381712aae253c7e60076f49b"
ENGINE_BINARY = "705f4aacbc15c8c28c01818617187454a077b8dfd432adfd95bb77e8443dab8c"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify_chapter():
    path = FIXTURE / "chapter-source.zip"
    report = json.loads((FIXTURE / "chapter-manifest.json").read_text())
    assert digest(path.read_bytes()) == report["archive_sha256"]
    with ZipFile(path) as archive:
        assert len(archive.namelist()) == len(set(archive.namelist())) == 117
        assert set(archive.namelist()) == set(report["files"])
        assert archive.testzip() is None
        for member in archive.infolist():
            name = member.filename
            assert name.startswith(("user/mods/signal-frontier/", "data/SF_ORIGINAL/"))
            assert ".." not in PurePosixPath(name).parts and "\\" not in name
            assert not member.is_dir() and member.file_size == report["files"][name]["size"]
            assert digest(archive.read(member)) == report["files"][name]["sha256"], name
    print(json.dumps({"archive_sha256": report["archive_sha256"], "verified_members": 117}))
    return path


def install(engine_zip, root, game_zip):
    assert digest(engine_zip.read_bytes()) == ENGINE_ARCHIVE
    root.mkdir()
    with ZipFile(engine_zip) as archive:
        archive.extractall(root)
    engine = root / "oxce-stock-windows-x64"
    assert digest((engine / "OpenXcom.exe").read_bytes()) == ENGINE_BINARY
    assert (engine / "LICENSE.txt").is_file() and (engine / "corresponding-source.tar.gz").is_file()
    assert not (engine / "data/UFO").exists() and not (engine / "data/TFTD").exists()
    with ZipFile(game_zip) as archive:
        for name in archive.namelist():
            if name.startswith("data/"):
                archive.extract(name, engine)
            else:
                archive.extract(name, root)
    print(json.dumps({"stock_executable_sha256": ENGINE_BINARY, "commercial_data_present": False}))


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--install", nargs=2, type=Path, metavar=("ENGINE_ZIP", "ROOT"))
    args = parser.parse_args()
    fixture = verify_chapter()
    if args.install:
        install(*args.install, fixture)
