#!/usr/bin/env python3
"""Assemble exact native candidates, compile the launcher, and build a per-user installer.

Copyright 2026 SemperSupra contributors. GPL-3.0-or-later.
This recipe does not recompile or modify engine/game code.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tarfile
import urllib.request
import zipfile


def sha(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def record(path, root):
    return dict(path=path.relative_to(root).as_posix(), bytes=path.stat().st_size, sha256=sha(path))


def safe_name(name):
    p = PurePosixPath(name)
    if p.is_absolute() or ".." in p.parts or ":" in name or "\\" in name:
        raise RuntimeError("unsafe archive member")
    return p


def extract_zip(source, target, strip_root=False):
    with zipfile.ZipFile(source) as archive:
        if archive.testzip() is not None:
            raise RuntimeError("ZIP CRC failed")
        roots = {safe_name(e.filename).parts[0] for e in archive.infolist()}
        if strip_root and len(roots) != 1:
            raise RuntimeError("engine ZIP requires one root")
        seen = set()
        for entry in archive.infolist():
            p = safe_name(entry.filename)
            if entry.is_dir():
                continue
            if (entry.external_attr >> 16) & 0xF000 == 0xA000:
                raise RuntimeError("ZIP links are not allowed")
            relative = PurePosixPath(*p.parts[1:]) if strip_root else p
            if not relative.parts or str(relative).lower() in seen:
                raise RuntimeError("duplicate or empty ZIP member")
            seen.add(str(relative).lower())
            destination = target.joinpath(*relative.parts)
            destination.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(entry) as src, destination.open("xb") as out:
                shutil.copyfileobj(src, out)


def logged(command, evidence, name, timeout=300):
    result = subprocess.run([str(x) for x in command], stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, timeout=timeout, check=False)
    (evidence / (name + ".log")).write_bytes(result.stdout)
    print(name, "exit", result.returncode, flush=True)
    if result.returncode:
        print(result.stdout.decode("utf-8", errors="replace")[-10000:], flush=True)
        raise RuntimeError(name + " failed")
    return result.stdout.decode("utf-8", errors="replace")


def game_source(lock, work, stage):
    info = lock["game"]["source"]
    archive_path = work / "public-game-source.tar.gz"
    url = "https://codeload.github.com/" + info["repository"] + "/tar.gz/" + info["commit"]
    urllib.request.urlretrieve(url, archive_path)
    if sha(archive_path) != info["archiveSha256"]:
        raise RuntimeError("public source archive mismatch")
    with tarfile.open(archive_path) as archive:
        root = archive.getmembers()[0].name.split("/")[0] + "/" + info["sourcePrefix"]
        for name, blob in info["files"].items():
            safe_name(name); member = archive.getmember(root + name)
            if not member.isfile():
                raise RuntimeError("source entry is not a regular file")
            data = archive.extractfile(member).read()
            if hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() != blob:
                raise RuntimeError("raw source blob mismatch: " + name)
            target = stage / "project-source" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    write(stage / "source" / "project-source-receipt.json", info)


def add_crt(work, stage, evidence):
    """Use only the installed Visual Studio x64 redistributable CRT directory."""
    vswhere = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft Visual Studio/Installer/vswhere.exe"
    result = logged([vswhere, "-latest", "-products", "*", "-requires",
                     "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"], evidence, "vswhere")
    vs = Path(result.strip())
    versions = sorted((vs / "VC/Redist/MSVC").glob("14.*"),
                      key=lambda p: tuple(int(x) for x in p.name.split(".")))
    candidates = [p / "x64/Microsoft.VC143.CRT" for p in versions if (p / "x64/Microsoft.VC143.CRT").is_dir()]
    if not candidates:
        raise RuntimeError("installed x64 VC143 redistributable CRT not found")
    crt = candidates[-1]
    files = list(sorted(crt.glob("*.dll")))
    if not {"vcruntime140.dll", "msvcp140.dll"}.issubset({p.name.lower() for p in files}):
        raise RuntimeError("required app-local runtime files absent")
    entries = []
    for path in files:
        entries.append(record(path, crt))
        for variant in ("stock", "modlab"):
            shutil.copyfile(path, stage / "engines" / variant / path.name)
    license_dir = stage / "notices" / "microsoft-runtime"
    license_dir.mkdir(parents=True)
    terms = [p for p in (vs / "Licenses").rglob("*") if p.is_file() and p.suffix.lower() in (".txt", ".rtf", ".html", ".htm") and ("1033" in p.parts or "en" in p.parts)] if (vs / "Licenses").is_dir() else []
    for index, path in enumerate(terms):
        shutil.copyfile(path, license_dir / (str(index) + "-" + path.name))
    (license_dir / "REDISTRIBUTION.md").write_text(
        "# Microsoft Visual C++ app-local runtime\n\n"
        "Unmodified x64 Microsoft.VC143.CRT files from the licensed build runner's Visual Studio redist directory. "
        "These proprietary system runtime files are not relicensed under the engine or launcher GPL.\n\n"
        "Distribution terms and allowed files: https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution\n"
        "App-local deployment: https://learn.microsoft.com/en-us/cpp/windows/choosing-a-deployment-method\n"
        "License directory: https://visualstudio.microsoft.com/license-terms/\n\n"
        "App-local copies require package updates for servicing; the OS Universal CRT is supplied by supported Windows.\n",
        encoding="utf-8")
    write(stage / "source" / "app-local-crt.json", dict(source_directory=str(crt), files=entries,
          copied_license_files=len(terms), deployment="app-local", rebuilt=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--inputs", type=Path, required=True)
    parser.add_argument("--work", type=Path, required=True)
    args = parser.parse_args()
    recipe = Path(__file__).resolve().parent
    lock = json.loads((recipe / "inputs.lock.json").read_text())
    work = args.work.resolve(); work.mkdir()
    evidence = work / "evidence"; evidence.mkdir()
    stage = work / "OXCE-SignalFrontier"; stage.mkdir()
    for variant in ("stock", "modlab"):
        candidate = args.inputs / ("engine-windows-x64-" + variant) / ("oxce-" + variant + "-windows-x64.zip")
        if sha(candidate) != lock["engines"][variant]["archive_sha256"]:
            raise RuntimeError("fixed engine artifact mismatch: " + variant)
        target = stage / "engines" / variant
        extract_zip(candidate, target, strip_root=True)
        for entry in json.loads((target / "file-manifest.json").read_text()):
            file = target / entry["path"]; safe_name(entry["path"])
            if sha(file) != entry["sha256"] or file.stat().st_size != entry["bytes"]:
                raise RuntimeError("engine file manifest mismatch")
        if sha(target / "OpenXcom.exe") != lock["engines"][variant]["exe_sha256"]:
            raise RuntimeError("engine executable mismatch")
    game_zip = args.inputs / "sf-source-stage/signal-frontier-source.zip"
    if sha(game_zip) != lock["game"]["archive_sha256"]:
        raise RuntimeError("fixed generated game stage mismatch")
    pipeline_path = args.inputs / "sf-source-stage/pipeline-receipt.json"
    if sha(pipeline_path) != lock["game"]["pipeline_receipt_sha256"]:
        raise RuntimeError("game pipeline receipt mismatch")
    pipeline = json.loads(pipeline_path.read_text())
    if pipeline.get("missionSourceGate") != "BLOCKED" or pipeline.get("sourceArchiveSHA256") != sha(game_zip):
        raise RuntimeError("mission gate or source stage binding changed")
    extract_zip(game_zip, stage / "game")
    game_files = [p for p in (stage / "game").rglob("*") if p.is_file()]
    if len(game_files) != lock["game"]["files"]:
        raise RuntimeError("generated stage file count changed")
    for file in game_files:
        name = file.relative_to(stage / "game").as_posix()
        if not (name.startswith("data/SF_ORIGINAL/") or name.startswith("user/mods/signal-frontier/")):
            raise RuntimeError("unapproved stage root: " + name)
    (stage / "source").mkdir()
    shutil.copyfile(game_zip, stage / "source/signal-frontier-stage.zip")
    shutil.copyfile(args.inputs / "sf-source-stage/pipeline-receipt.json", stage / "source/pipeline-receipt.json")
    shutil.copyfile(recipe / "inputs.lock.json", stage / "source/inputs.lock.json")
    game_source(lock, work, stage)
    add_crt(work, stage, evidence)
    for file in recipe.iterdir():
        if file.is_file():
            destination = stage / "source/launcher" / file.name
            destination.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(file, destination)
    shutil.copyfile(stage / "engines/stock/LICENSE.txt", stage / "LICENSE.txt")
    shutil.copyfile(recipe / "README.md", stage / "README.md")
    csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    logged([csc, "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
            "/win32manifest:" + str(recipe / "launcher.manifest"),
            "/reference:System.dll", "/reference:System.Core.dll", "/reference:System.Drawing.dll",
            "/reference:System.Windows.Forms.dll", "/reference:System.Web.Extensions.dll",
            "/out:" + str(stage / "Launcher.exe"), recipe / "Launcher.cs"], evidence, "compile-launcher")
    (stage / "Launcher.exe.config").write_text('<?xml version="1.0"?><configuration><startup><supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.8" /></startup></configuration>\n', encoding="utf-8")
    for filename, variant in (("Play.cmd", "stock"), ("Inspect.cmd", "modlab")):
        (stage / filename).write_bytes(('@echo off\r\nstart "" "%~dp0Launcher.exe" --variant ' + variant + '\r\n').encode())
    entries = [record(p, stage) for p in sorted(stage.rglob("*")) if p.is_file()]
    write(stage / "package-manifest.json", dict(format="oxce/native-suite/v1", game_sha256=lock["game"]["archive_sha256"],
          engine_upstream=lock["engines"]["upstream"], mission_source_gate="BLOCKED", files=entries))
    portable = work / "oxce-signal-frontier-windows-x64.zip"
    with zipfile.ZipFile(portable, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(stage.rglob("*")):
            if path.is_file(): archive.write(path, "OXCE-SignalFrontier/" + path.relative_to(stage).as_posix())
    uninstall = work / "uninstall-files.nsh"
    lines = []
    for path in sorted(stage.rglob("*")):
        if path.is_file():
            name = str(path.relative_to(stage)).replace("$", "$$").replace('"', '$\\"')
            lines.append('Delete "$INSTDIR\\' + name + '"')
    for path in sorted((p for p in stage.rglob("*") if p.is_dir()), key=lambda p: len(p.parts), reverse=True):
        name = str(path.relative_to(stage)).replace("$", "$$").replace('"', '$\\"')
        lines.append('RMDir "$INSTDIR\\' + name + '"')
    uninstall.write_text("\n".join(lines) + "\n", encoding="utf-8")
    nsis = Path(os.environ["ProgramFiles(x86)"]) / "NSIS/makensis.exe"
    logged([nsis, "/VERSION"], evidence, "nsis-version")
    installer = work / "oxce-signal-frontier-setup-x64.exe"
    logged([nsis, "/V3", "/DSTAGE=" + str(stage), "/DOUTPUT=" + str(installer),
            "/DUNINSTALL_FILES=" + str(uninstall), recipe / "installer.nsi"], evidence, "compile-installer", timeout=600)
    write(evidence / "package-result.json", dict(format="oxce/native-suite-package/v1", recipe_commit=os.environ.get("RECIPE_COMMIT"),
          inputs=lock, portable=record(portable, work), installer=record(installer, work),
          launcher=record(stage / "Launcher.exe", stage), files=len(entries) + 1,
          installation="PER_USER", elevation="NOT_REQUESTED", signature="UNSIGNED_CANDIDATE",
          first_mission="BLOCKED", windows_11="NOT_RUN", audio="NOT_QUALIFIED", gameplay="STRATEGIC_PREVIEW_ONLY"))
    for path in (portable, installer):
        path.with_suffix(path.suffix + ".sha256").write_text(sha(path) + "  " + path.name + "\n", encoding="utf-8")
    print(json.dumps(dict(package="BUILT", portable_sha256=sha(portable), installer_sha256=sha(installer))), flush=True)


if __name__ == "__main__":
    main()
