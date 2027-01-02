#!/usr/bin/env python3
"""Build the pinned OXCE Windows x64 stock/ModLab distribution experiment.

Copyright 2026 SemperSupra contributors. GPL-3.0-or-later.
Only public source archives and the pinned public ModLab implementation are read.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import struct
import subprocess
import sys
import tarfile
import time
import urllib.request
import uuid
import zipfile

START = time.monotonic()
CORRELATION = os.environ.get("OXCE_CORRELATION_ID") or str(uuid.uuid4())
SEQUENCE = 0


def event(kind, phase, status, **fields):
    global SEQUENCE
    SEQUENCE += 1
    row = dict(schema="oxce/windows-package/v1", timestamp=datetime.datetime.now(
        datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        correlation_id=CORRELATION, sequence=SEQUENCE, event=kind,
        operation="native-windows-package", phase=phase, status=status,
        elapsed_ms=round((time.monotonic() - START) * 1000), **fields)
    print(json.dumps(row), file=sys.stderr, flush=True)


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def git_blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def json_write(path, data):
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def download(url, target):
    event("phase-begin", "download", "running", source=url)
    request = urllib.request.Request(url, headers={"User-Agent": "OXCE-public-native-build"})
    with urllib.request.urlopen(request, timeout=120) as response, target.open("wb") as out:
        shutil.copyfileobj(response, out)
    event("phase-end", "download", "success", bytes=target.stat().st_size,
          sha256=digest(target))


def archive_members(archive):
    """Reject archive links/special entries and paths outside its single root."""
    members = archive.getmembers()
    roots = set()
    for member in members:
        p = PurePosixPath(member.name)
        if p.is_absolute() or ".." in p.parts or "\\" in member.name:
            raise RuntimeError("unsafe source archive path")
        if not (member.isdir() or member.isfile()):
            raise RuntimeError("source archive contains a non-file entry")
        roots.add(p.parts[0])
    if len(roots) != 1:
        raise RuntimeError("source archive does not have one root")
    return members, roots.pop()


def extract_upstream(archive_path, destination):
    destination.mkdir()
    with tarfile.open(archive_path, "r:gz") as archive:
        members, root = archive_members(archive)
        for member in members:
            relative = PurePosixPath(member.name).relative_to(root)
            if not relative.parts:
                continue
            target = destination.joinpath(*relative.parts)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(member) as source, target.open("wb") as out:
                    shutil.copyfileobj(source, out)


def run_logged(command, cwd, log, timeout, env=None):
    event("phase-begin", log.stem, "running", command=command)
    launched = time.monotonic()
    with log.open("wb") as output:
        process = subprocess.Popen(command, cwd=cwd, env=env, stdout=output,
                                   stderr=subprocess.STDOUT)
        while True:
            try:
                code = process.wait(timeout=30)
                break
            except subprocess.TimeoutExpired:
                event("heartbeat", log.stem, "running", pid=process.pid,
                      log_bytes=log.stat().st_size,
                      child_elapsed_ms=round((time.monotonic() - launched) * 1000))
                if time.monotonic() - launched > timeout:
                    process.kill()
                    process.wait()
                    raise RuntimeError(f"{log.stem} exceeded {timeout} seconds")
    event("phase-end", log.stem, "success" if code == 0 else "failure", exit_code=code)
    if code:
        print(log.read_text(encoding="utf-8", errors="replace")[-16000:], file=sys.stderr)
        raise RuntimeError(f"{log.stem} failed with exit code {code}")
    return log.read_text(encoding="utf-8", errors="replace")


def pe_identity(path):
    data = path.read_bytes()
    if data[:2] != b"MZ":
        raise RuntimeError(f"not a PE file: {path.name}")
    offset = struct.unpack_from("<I", data, 0x3C)[0]
    if data[offset:offset + 4] != b"PE\0\0":
        raise RuntimeError("bad PE signature")
    machine = struct.unpack_from("<H", data, offset + 4)[0]
    if machine != 0x8664:
        raise RuntimeError(f"expected AMD64 image, observed {machine:#x}")
    return {"file": path.name, "sha256": digest(path), "bytes": len(data),
            "pe_machine": "AMD64", "pe_timestamp": struct.unpack_from("<I", data, offset + 8)[0]}


def prepare(args, lock, work, evidence):
    upstream = lock["upstream"]
    archive_path = work / "upstream.tar.gz"
    download(upstream["archive"], archive_path)
    if digest(archive_path) != upstream["archive_sha256"]:
        raise RuntimeError("immutable upstream archive hash changed")
    source = work / "engine-source"
    extract_upstream(archive_path, source)
    for name, expected in upstream["verify_blobs"].items():
        data = (source / name).read_bytes()
        # Git archive applies upstream .gitattributes eol=crlf to the VC project.
        # Check its canonical Git blob without changing the extracted build bytes.
        if upstream.get("archive_eol", {}).get(name) == "crlf":
            data = data.replace(b"\r\n", b"\n")
        observed = git_blob(data)
        if observed != expected:
            raise RuntimeError(f"upstream source identity mismatch: {name}: {observed}")
    overlay_manifest = []
    if args.variant == "modlab":
        overlay = lock["modlab"]
        public_archive = work / "public-overlay-source.tar.gz"
        download(overlay["archive"], public_archive)
        with tarfile.open(public_archive, "r:gz") as archive:
            _, root = archive_members(archive)
            for name, expected in overlay["blobs"].items():
                member = archive.getmember(root + "/" + overlay["prefix"] + name)
                data = archive.extractfile(member).read()
                if git_blob(data) != expected:
                    raise RuntimeError(f"public overlay identity mismatch: {name}")
                (source / name).write_bytes(data)
                overlay_manifest.append(dict(path=name, git_blob=expected,
                                             sha256=hashlib.sha256(data).hexdigest()))
    # Archive before compilation: no object files, generated binaries or private tree.
    with tarfile.open(evidence / "corresponding-source.tar.gz", "w:gz") as archive:
        for path in sorted(source.rglob("*")):
            if path.is_file():
                archive.add(path, arcname="engine/" + path.relative_to(source).as_posix(), recursive=False)
        for path in sorted(Path(__file__).parent.iterdir()):
            if path.is_file() and path.suffix in (".py", ".json", ".md"):
                archive.add(path, arcname="recipe/" + path.name, recursive=False)
    json_write(evidence / "source-provenance.json", dict(
        variant=args.variant, upstream=upstream["commit"],
        upstream_archive_sha256=digest(archive_path),
        public_modlab_commit=lock["modlab"]["commit"] if args.variant == "modlab" else None,
        overlay=overlay_manifest,
        recipe_commit=os.environ.get("RECIPE_COMMIT", "local"),
        corresponding_source_sha256=digest(evidence / "corresponding-source.tar.gz"),
        original_retail_resources="NOT_INCLUDED"))
    return source


def validate_modlab(exe, runtime, stage, lock, work, evidence):
    candidate = stage / "signal-frontier-source.zip"
    if digest(candidate) != lock["game_probe"]["package_sha256"]:
        raise RuntimeError("game probe does not match the fixed native baseline")
    profile = work / "isolated-loader-profile"
    profile.mkdir()
    with zipfile.ZipFile(candidate) as archive:
        if archive.testzip() is not None:
            raise RuntimeError("game probe ZIP CRC mismatch")
        for entry in archive.infolist():
            p = PurePosixPath(entry.filename)
            if p.is_absolute() or ".." in p.parts or "\\" in entry.filename:
                raise RuntimeError("unsafe game package path")
        archive.extractall(profile)
    for name in ("common", "standard"):
        shutil.copytree(runtime / "data" / name, profile / "data" / name)
    for name in ("config", "temp", "appdata", "localappdata"):
        (profile / name).mkdir()
    (profile / "config" / "options.cfg").write_text(
        "mods:\n  - id: signal-frontier\n    active: true\noptions:\n  mute: true\n"
        "  playIntro: false\n  lazyLoadResources: true\n", encoding="utf-8")
    env = os.environ.copy()
    env.update(OXCE_VALIDATE_RULESETS="1", OXCE_COMPILE_TRACE=str(evidence / "compile-trace.jsonl"),
               OXCE_CORRELATION_ID=CORRELATION, SDL_STDIO_REDIRECT="0", APPDATA=str(profile / "appdata"),
               LOCALAPPDATA=str(profile / "localappdata"), TEMP=str(profile / "temp"),
               TMP=str(profile / "temp"))
    command = [str(exe), "-data", str(profile / "data"), "-user", str(profile / "user"),
               "-cfg", str(profile / "config"), "-master", "signal-frontier"]
    try:
        stdout = run_logged(command, profile, evidence / "validate-rulesets.log", 120, env)
    finally:
        if (profile / "user" / "openxcom.log").exists():
            shutil.copyfile(profile / "user" / "openxcom.log", evidence / "loader-engine.log")
    if "OXCE ruleset validation succeeded." not in stdout:
        raise RuntimeError("native authoritative loader success marker is absent")
    rows = [json.loads(line) for line in (evidence / "compile-trace.jsonl").read_text(
        encoding="utf-8").splitlines()]
    if not rows or [row["sequence"] for row in rows] != list(range(1, len(rows) + 1)):
        raise RuntimeError("incomplete or non-monotonic observer trace")
    if not any(row.get("kind") == "phase-end" and row.get("phase") == "validate-rulesets"
               and row.get("outcome") == "success" for row in rows):
        raise RuntimeError("authoritative loader trace completion missing")
    json_write(evidence / "loader-result.json", dict(
        native_ruleset_load="PASS", observer_trace="COMPLETE", trace_events=len(rows),
        game_package_sha256=digest(candidate), windows_gui="NOT_RUN",
        audio="NOT_RUN", gameplay="NOT_RUN", correlation_id=CORRELATION))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--variant", required=True, choices=("stock", "modlab"))
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--game-stage", type=Path)
    args = parser.parse_args()
    if os.name != "nt":
        parser.error("this experiment must run on a Windows x64 host")
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=False)
    evidence = work / "evidence"
    evidence.mkdir()
    lock = json.loads(Path(__file__).with_name("sources.lock.json").read_text(encoding="utf-8"))
    event("start", "prepare", "running", variant=args.variant)
    try:
        source = prepare(args, lock, work, evidence)
        build = ["msbuild", str(source / "src" / "OpenXcom.2010.sln"), "/m", "/v:minimal",
                 "/p:Configuration=Release", "/p:Platform=x64", "/p:PreferredToolArchitecture=x64"]
        run_logged(["msbuild", "-version"], source, evidence / "msbuild-version.log", 60)
        run_logged(build, source, evidence / "build.log", 2100)
        runtime = work / ("oxce-" + args.variant + "-windows-x64")
        runtime.mkdir()
        exe = runtime / "OpenXcom.exe"
        shutil.copyfile(source / "bin" / "x64" / "Release" / "OpenXcom.exe", exe)
        for path in sorted((source / "deps" / "lib" / "x64").glob("*.dll")):
            shutil.copyfile(path, runtime / path.name)
        (runtime / "data").mkdir()
        for name in ("common", "standard"):
            shutil.copytree(source / "bin" / name, runtime / "data" / name)
        shutil.copyfile(source / "LICENSE.txt", runtime / "LICENSE.txt")
        shutil.copyfile(source / "README.md", runtime / "UPSTREAM-README.md")
        shutil.copyfile(Path(__file__).with_name("README.md"), runtime / "README.md")
        notice_root = runtime / "notices"
        notice_root.mkdir()
        for name in ("deps/include/SDL", "libs/miniz", "libs/rapidyaml"):
            src = source / name
            for p in src.rglob("*"):
                if p.is_file() and (p.suffix == ".h" and name.endswith("SDL") or
                                   any(x in p.name.lower() for x in ("license", "copying", "notice"))):
                    dest = notice_root / p.relative_to(source)
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(p, dest)
        identities = [pe_identity(exe)] + [pe_identity(p) for p in sorted(runtime.glob("*.dll"))]
        json_write(evidence / "pe-identities.json", identities)
        for name in ("corresponding-source.tar.gz", "source-provenance.json", "pe-identities.json"):
            shutil.copyfile(evidence / name, runtime / name)
        file_manifest = [{"path": p.relative_to(runtime).as_posix(), "sha256": digest(p),
                          "bytes": p.stat().st_size} for p in sorted(runtime.rglob("*")) if p.is_file()]
        json_write(runtime / "file-manifest.json", file_manifest)
        archive_path = work / (runtime.name + ".zip")
        with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
            for p in sorted(runtime.rglob("*")):
                if p.is_file():
                    archive.write(p, runtime.name + "/" + p.relative_to(runtime).as_posix())
        (work / (runtime.name + ".sha256")).write_text(
            digest(archive_path) + "  " + archive_path.name + "\n", encoding="utf-8")
        json_write(evidence / "candidate-package.json", dict(
            build="PASS", pe_architecture="AMD64", package_sha256=digest(archive_path),
            native_acceptance="PENDING_SEPARATE_CHECKS"))
        # SDL1 WinMain supports this switch; keep authoritative stdout in the
        # captured subprocess stream instead of silently redirecting to stdout.txt.
        native_env = os.environ.copy()
        native_env["SDL_STDIO_REDIRECT"] = "0"
        version = run_logged([str(exe), "-version"], runtime, evidence / "native-version.log", 30, native_env)
        if "8.6.5" not in version:
            raise RuntimeError("native engine version output did not identify 8.6.5")
        if args.variant == "modlab" and args.game_stage:
            validate_modlab(exe, runtime, args.game_stage.resolve(), lock, work, evidence)
        json_write(evidence / "package-result.json", dict(
            format="oxce/windows-package-result/v1", variant=args.variant,
            build="PASS", pe_architecture="AMD64", native_version_start="PASS",
            package_sha256=digest(archive_path), package_bytes=archive_path.stat().st_size,
            upstream=lock["upstream"]["commit"],
            modlab_overlay=lock["modlab"]["commit"] if args.variant == "modlab" else None,
            corresponding_source_sha256=digest(evidence / "corresponding-source.tar.gz"),
            dependency_binaries="UNCHANGED_PINNED_UPSTREAM", dependency_rebuild="NOT_RUN",
            windows_11_gui="NOT_RUN", audio="NOT_RUN", gameplay="NOT_RUN",
            installer="NOT_PRODUCED", public_release="NOT_PUBLISHED"))
        event("completion", "package", "success", package_sha256=digest(archive_path))
    except Exception as error:
        json_write(evidence / "first-failure.json", {"error": str(error), "variant": args.variant})
        event("failure", "package", "failure", error=str(error))
        raise


if __name__ == "__main__":
    main()
