from hashlib import sha256
import json
from pathlib import Path
import sys
from zipfile import ZipFile


def build_receipt(root):
    log = root / "evidence"
    result = json.loads((log / "package-result.json").read_text())
    tools = json.loads((log / "launcher-toolchain.json").read_text())
    for kind in ("portable", "installer"):
        artifact = result[kind]
        actual = (root / artifact["path"]).read_bytes()
        assert sha256(actual).hexdigest() == artifact["sha256"]
        assert len(actual) == artifact["bytes"]
    with ZipFile(root / result["portable"]["path"]) as archive:
        assert archive.testzip() is None
        assert len(archive.namelist()) == len(set(archive.namelist())) == result["files"]
        assert all(entry.date_time == (1980, 1, 1, 0, 0, 0) and entry.external_attr == 0o100644 << 16
                   for entry in archive.infolist())
        assert sha256(archive.read("OXCE-SignalFrontier/Launcher.exe")).hexdigest() == result["launcher"]["sha256"]
    return result, tools, (log / "nsis-version.log").read_text().strip()


if __name__ == "__main__":
    root = Path(sys.argv[1])
    first, first_tools, first_nsis = build_receipt(root / "reproducible-windows-first")
    second, second_tools, second_nsis = build_receipt(root / "reproducible-windows-second")
    assert first["recipe_commit"] == second["recipe_commit"] and first["inputs"] == second["inputs"]
    assert first_tools == second_tools, "Roslyn or reference assembly inputs differed"
    assert first_nsis == second_nsis, "NSIS versions differed"
    fields = ("launcher", "portable", "installer")
    comparisons = {field: {"first_sha256": first[field]["sha256"], "second_sha256": second[field]["sha256"],
                           "equal": first[field] == second[field]} for field in fields}
    print(json.dumps({"compiler": first_tools["compiler_version"], "nsis": first_nsis,
                      "files": first["files"], "comparison": comparisons}, indent=2))
    assert all(value["equal"] for value in comparisons.values()), "Independent Windows builds differed"
