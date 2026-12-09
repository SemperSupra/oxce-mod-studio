#!/usr/bin/env python3
"""Independent offline readback of the retained native Windows candidates."""
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import stat
import struct
import subprocess
import sys
import zipfile

PINS = {
    "previous": (15939435323, "7c1396c3e50805a4d7271d5473f22739673d4403cba340c25a34a87a6f4ef168"),
    "corrected": (16307985162, "df833b25aee77635c99c5448cc083ca0d7879665d562d773b46f0b347d1e94f3"),
    "runtime": (16306552330, "a68865b76410752a58f59733cbcb8f126b20d817873a8cc96e8f1e7668573368"),
}
HEAD = "1d7fe9f69a8e23256dcbd490bf493064e4a7532d"
GAME = "ee79622513430605c5d4ee7575d60caf6300877eee43f7d2e93ff4ad67a4dd32"
BASELINE = "9dc3cf426176ceb86185a37b118b810c75da9cf0dfbf2af812d6b8c009a61824"
EXES = {
    "stock": "705f4aacbc15c8c28c01818617187454a077b8dfd432adfd95bb77e8443dab8c",
    "modlab": "eea9bcf6640a57374c3498d591c6a4006b36332825918423c7a859d979d479b3",
}
PORTABLE = "d98ccded6ff7e3ba27693237d395a074e3782265f73f790f1468bf11f3e5ef95"
INSTALLER = "137519d2e65b2358714d5c972212f1ec79487f94aa4d543180838b037b33c840"
CORRECTION = "2c74ea81694ffb781ac3ffb2d252f032c43c66f4de387295949932d47f013fd9"
PORTABLE_NAME = "oxce-signal-frontier-windows-x64.zip"
INSTALLER_NAME = "oxce-signal-frontier-setup-x64.exe"
ROOT = "OXCE-SignalFrontier/"

def require(ok, message):
    if not ok:
        raise ValueError(message)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def unique_object(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate JSON key: " + key)
        result[key] = value
    return result

def decoded(raw):
    return json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object)

def index(z):
    infos = z.infolist()
    require(0 < len(infos) <= 8192, "invalid member count")
    require(sum(x.file_size for x in infos) <= 1024**3, "archive expansion limit")
    result, aliases = {}, set()
    for x in infos:
        path = PurePosixPath(x.filename)
        require(not path.is_absolute() and ".." not in path.parts and "\\" not in x.filename
                and ":" not in x.filename and not stat.S_ISLNK(x.external_attr >> 16),
                "unsafe member: " + x.filename)
        if x.is_dir():
            continue
        require(x.filename not in result and x.filename.casefold() not in aliases,
                "duplicate member or case alias: " + x.filename)
        result[x.filename] = x
        aliases.add(x.filename.casefold())
    require(z.testzip() is None, "archive CRC mismatch")
    return result

def named(z, suffix):
    keys = [x for x in z.namelist() if x == suffix or x.endswith("/" + suffix)]
    require(len(keys) == 1, "missing or ambiguous member: " + suffix)
    return z.read(keys[0])

def download(label, directory):
    ident, digest = PINS[label]
    path = directory / (label + ".zip")
    with path.open("xb") as f:
        subprocess.run(["gh", "api", f"repos/SemperSupra/oxce-mod-studio/actions/artifacts/{ident}/zip"],
                       stdout=f, check=True, timeout=180)
    with path.open("rb") as f:
        require(hashlib.file_digest(f, "sha256").hexdigest() == digest, "provider digest mismatch")
    return path

def machine(data):
    require(data[:2] == b"MZ" and len(data) >= 64, "missing DOS header")
    offset = struct.unpack_from("<I", data, 60)[0]
    require(offset <= len(data) - 24 and data[offset:offset+4] == b"PE\0\0", "missing PE header")
    return struct.unpack_from("<H", data, offset + 4)[0]

def check_record(data, record):
    require(len(data) == record["bytes"] and sha(data) == record["sha256"],
            "manifest mismatch: " + record["path"])

def verify_package(path, corrected):
    with zipfile.ZipFile(path) as outer:
        outer_index = index(outer)
        require(len(outer_index) == 4, "unexpected distribution envelope")
        p, i = named(outer, PORTABLE_NAME), named(outer, INSTALLER_NAME)
        for name, data in [(PORTABLE_NAME, p), (INSTALLER_NAME, i)]:
            parts = named(outer, name + ".sha256").decode("utf-8").split()
            require(parts == [sha(data), name], "sidecar mismatch: " + name)
        require(machine(i) in (0x14c, 0x8664), "invalid installer PE")
        if corrected:
            require(sha(p) == PORTABLE and sha(i) == INSTALLER, "build log identity mismatch")
        with zipfile.ZipFile(io.BytesIO(p)) as z:
            members = index(z)
            require(all(x.startswith(ROOT) for x in members), "unexpected portable root")
            manifest = decoded(z.read(ROOT + "package-manifest.json"))
            require(manifest["format"] == "oxce/native-suite/v1" and manifest["game_sha256"] == GAME
                    and manifest["mission_source_gate"] == "BLOCKED", "scope or game mismatch")
            specs = {r["path"]:r for r in manifest["files"]}
            require(len(specs) == len(manifest["files"]) and set(members) ==
                    {ROOT + n for n in specs} | {ROOT + "package-manifest.json"}, "manifest membership mismatch")
            for name, spec in specs.items():
                check_record(z.read(ROOT + name), spec)
            for engine, digest in EXES.items():
                data = z.read(ROOT + "engines/" + engine + "/OpenXcom.exe")
                require(machine(data) == 0x8664 and sha(data) == digest, "engine identity mismatch")
                require("engines/" + engine + "/corresponding-source.tar.gz" in specs, "missing engine source")
            require(machine(z.read(ROOT + "Launcher.exe")) == 0x8664, "launcher not x64")
            require(sha(z.read(ROOT + "source/signal-frontier-stage.zip")) == GAME, "wrong game stage")
            pipeline = decoded(z.read(ROOT + "source/pipeline-receipt.json"))
            require(pipeline["missionSourceGate"] == "BLOCKED" and pipeline["sourceArchiveSHA256"] == GAME,
                    "mission scope changed")
            source = z.read(ROOT + "source/launcher/Launcher.cs")
            if corrected:
                require(sha(source) == CORRECTION, "correction source mismatch")
            require("LICENSE.txt" in specs and "README.md" in specs, "missing package notices")
            fixed = {name:spec["sha256"] for name,spec in specs.items()
                     if name.startswith(("game/", "project-source/")) or
                     name in ("source/inputs.lock.json", "source/signal-frontier-stage.zip",
                              "source/pipeline-receipt.json", "source/project-source-receipt.json") or
                     name.endswith("/corresponding-source.tar.gz") or name.endswith("/OpenXcom.exe")}
            return {"portableSha256":sha(p), "installerSha256":sha(i),
                    "members":len(members), "sourceSha256":sha(source), "fixed":fixed,
                    "launcherSha256":specs["Launcher.exe"]["sha256"]}

def verify_runtime(path):
    with zipfile.ZipFile(path) as z:
        members = index(z)
        accepted = decoded(named(z, "acceptance.json"))
        package = decoded(named(z, "package-result.json"))
        require(package["recipe_commit"] == HEAD and package["portable"]["sha256"] == PORTABLE
                and package["installer"]["sha256"] == INSTALLER, "wrong runtime/package binding")
        checks = {"installer":"PASS_PER_USER", "launcher_window":"PASS_CAPTURED",
                  "installed_modlab_loader":"PASS", "stock_native_load_save":"PASS",
                  "modlab_native_load_save":"PASS", "base_funds_parity":"PASS",
                  "normal_pause_save_load":"PASS", "settings_navigation":"PASS",
                  "volume_persistence":"PASS", "stock_modlab_settings_isolation":"PASS",
                  "native_reopen":"PASS", "concurrent_selected_save":"REJECTED",
                  "uninstall":"PASS_USER_STATE_RETAINED", "windows_11":"NOT_RUN",
                  "audible_audio":"NOT_TESTED", "first_mission":"BLOCKED"}
        for k,v in checks.items():
            require(accepted[k] == v, "unexpected runtime receipt: " + k)
        require(accepted["native_save_versions"] == 4 and accepted["native_gui_error_fatal_lines"] == 0
                and accepted["game_sha256"] == GAME, "runtime witness mismatch")
        require(package["signature"] == "UNSIGNED_CANDIDATE" and package["first_mission"] == "BLOCKED"
                and package["gameplay"] == "STRATEGIC_PREVIEW_ONLY", "package scope changed")
        prefix_candidates = [n for n in members if n.endswith("save-history/signal-frontier/parity/current.json")]
        require(len(prefix_candidates) == 1, "missing retained save pointer")
        pointer_path = prefix_candidates[0]
        prefix = pointer_path[:-len("current.json")]
        current = decoded(z.read(pointer_path))["version"]
        versions = {}
        for n in members:
            if n.startswith(prefix + "versions/") and n.endswith("/manifest.json"):
                m = decoded(z.read(n))
                root = n[:-len("manifest.json")]
                require(m["id"] == PurePosixPath(root).name and m["game_sha256"] == GAME,
                        "save identity mismatch")
                require(m["id"] not in versions, "duplicate save version")
                entries = {r["path"]:r for r in m["files"]}
                require(len(entries) == len(m["files"]) and all("/" not in k and "\\" not in k for k in entries),
                        "invalid save record")
                require({x for x in members if x.startswith(root)} == {root + x for x in entries} | {n},
                        "save version membership mismatch")
                for name, record in entries.items():
                    check_record(z.read(root + name), record)
                versions[m["id"]] = (m, entries)
        require(len(versions) == 4 and current in versions, "version chain incomplete")
        chain = []
        node = current
        while node is not None:
            require(node in versions and node not in chain, "broken version ancestry")
            chain.append(node)
            node = versions[node][0]["parent"]
        require(len(chain) == 4, "version chain disconnected")
        first = versions[chain[-1]][1]
        require(first["strategic-new-game.asav"]["sha256"] == BASELINE, "original save bytes changed")
        for label, variant, version in (("stock","stock",chain[2]), ("modlab","modlab",chain[1]),
                                        ("stock-reopen","stock",chain[0])):
            native = named(z, label + "-native-quick.asav")
            require(versions[version][1]["_quick_.asav"]["sha256"] == sha(native), "native save readback mismatch")
            receipt = accepted[label.replace("-", "_")]
            require(receipt["engine_sha256"] == EXES[variant] and receipt["save_version"] == version
                    and receipt["exit_code"] == 0, "native engine/session identity mismatch")
        return {"members":len(members), "saveVersions":len(chain), "checks":checks,
                "launcherSha256":package["launcher"]["sha256"], "nativeWarnings":accepted["native_fullscreen_mode_warnings"]}

def main():
    group, root = sys.argv[1:]
    out = Path(root)
    out.mkdir(parents=True, exist_ok=False)
    if group == "package":
        old = verify_package(download("previous", out), False)
        new = verify_package(download("corrected", out), True)
        require(old["fixed"] == new["fixed"], "game/engine/source payload drift")
        fixed = len(new.pop("fixed"))
        old.pop("fixed")
        require(old["sourceSha256"] != new["sourceSha256"], "launcher correction absent")
        result = {"previous":old,"corrected":new,"unchangedFixedFiles":fixed}
    elif group == "runtime":
        result = verify_runtime(download("runtime", out))
    else:
        raise ValueError("unknown group")
    result.update(scope="RETAINED_NATIVE_WINDOWS_STRATEGIC_PREVIEW", release="NOT_QUALIFIED",
                  deployment="NOT_DEPLOYED")
    (out / "receipt.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, sort_keys=True))

if __name__ == "__main__":
    main()
