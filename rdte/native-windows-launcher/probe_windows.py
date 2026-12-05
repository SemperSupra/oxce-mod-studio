#!/usr/bin/env python3
"""Exercise the installed launcher and real native engines on a Windows desktop.

Copyright 2026 SemperSupra contributors. GPL-3.0-or-later.
No native save is fabricated or edited. A verified native Linux save is copied
through the launcher, loaded, and saved by the actual Windows engines.
"""
from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import winreg

from PIL import Image, ImageGrab
import yaml

user32 = ctypes.WinDLL("user32", use_last_error=True)
callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user32.EnumWindows.argtypes = [callback_type, wintypes.LPARAM]
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
user32.GetForegroundWindow.restype = wintypes.HWND


class MouseInput(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class KeyboardInput(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class InputUnion(ctypes.Union):
    _fields_ = [("mi", MouseInput), ("ki", KeyboardInput)]


class Input(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("data", InputUnion)]


user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(Input), ctypes.c_int]
user32.SendInput.restype = wintypes.UINT


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def wait_for(predicate, seconds, description):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        value = predicate()
        if value:
            return value
        time.sleep(0.25)
    raise RuntimeError("timeout: " + description)


def window_for(pid):
    windows = []
    @callback_type
    def visit(hwnd, unused):
        process = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(process))
        if process.value == pid and user32.IsWindowVisible(hwnd):
            windows.append(hwnd)
        return True
    user32.EnumWindows(visit, 0)
    return windows[0] if windows else None


def key(hwnd, virtual_key):
    user32.SetForegroundWindow(hwnd)
    if user32.GetForegroundWindow() != hwnd:
        raise RuntimeError("native target did not become the foreground window")
    scan = user32.MapVirtualKeyW(virtual_key, 0)
    down = Input(type=1, data=InputUnion(ki=KeyboardInput(wVk=0, wScan=scan, dwFlags=0x8)))
    up = Input(type=1, data=InputUnion(ki=KeyboardInput(wVk=0, wScan=scan, dwFlags=0x8 | 0x2)))
    # SDL1 can read the DirectInput keyboard state rather than a posted WM_KEYDOWN.
    # SendInput follows the documented Windows scan-code input path.
    if user32.SendInput(1, ctypes.byref(down), ctypes.sizeof(Input)) != 1:
        raise ctypes.WinError(ctypes.get_last_error())
    time.sleep(0.1)
    if user32.SendInput(1, ctypes.byref(up), ctypes.sizeof(Input)) != 1:
        raise ctypes.WinError(ctypes.get_last_error())


def capture_window(hwnd, path):
    user32.SetForegroundWindow(hwnd); time.sleep(0.25)
    rect = wintypes.RECT(); user32.GetWindowRect(hwnd, ctypes.byref(rect))
    ImageGrab.grab(bbox=(rect.left, rect.top, rect.right, rect.bottom)).save(path)


def native_state(path):
    docs = list(yaml.safe_load_all(path.read_text(encoding="utf-8-sig")))
    if len(docs) != 2 or not isinstance(docs[1].get("bases"), list):
        raise RuntimeError("expected a genuine two-document strategic save")
    return {"funds": docs[1]["funds"], "bases": docs[1]["bases"]}


def launcher_command(launcher, home, result, *args):
    return [str(launcher), "--data-home", str(home), "--result", str(result), *args]


def call(command, timeout=180, env=None):
    process = subprocess.run(command, timeout=timeout, env=env, check=False)
    if process.returncode:
        raise RuntimeError("launcher operation failed with code " + str(process.returncode))


def capture_launcher(launcher, home, evidence):
    process = subprocess.Popen([str(launcher), "--data-home", str(home)])
    try:
        hwnd = wait_for(lambda: window_for(process.pid), 30, "launcher window")
        user32.SetForegroundWindow(hwnd); time.sleep(1)
        rect = wintypes.RECT(); user32.GetWindowRect(hwnd, ctypes.byref(rect))
        image = ImageGrab.grab(bbox=(rect.left, rect.top, rect.right, rect.bottom))
        image.save(evidence / "launcher-window.png")
        if len(image.convert("RGB").getcolors(image.width * image.height) or []) < 8:
            raise RuntimeError("launcher capture is blank")
        write(evidence / "launcher-window.json", {"pid": process.pid, "bounds": [rect.left, rect.top, rect.right, rect.bottom], "capture": "actual Windows desktop"})
        user32.PostMessageW(hwnd, 0x10, 0, 0); process.wait(timeout=20)
        if process.returncode != 0:
            raise RuntimeError("launcher window did not close normally")
    finally:
        if process.poll() is None: process.kill(); process.wait()


def run_engine(variant, launcher, home, evidence, filename, expected_state, lock_probe):
    result_path = evidence / (variant + "-session.json")
    command = launcher_command(launcher, home, result_path, "--mode", "play", "--variant", variant, "--slot", "parity", "--load", filename)
    # This runner has no physical audio device. SDL's native dummy driver allows
    # the real mixer/resources to initialize; it is not audible-output evidence.
    env = os.environ.copy(); env["SDL_AUDIODRIVER"] = "dummy"
    process = subprocess.Popen(command, env=env)
    receipt = None
    try:
        def running():
            if result_path.exists():
                row = read(result_path)
                if row.get("status") == "launcher-failed": raise RuntimeError(row["error"])
                if row.get("status") == "running": return row
            if process.poll() is not None: raise RuntimeError("launcher exited before starting the engine")
        receipt = wait_for(running, 75, "engine session")
        hwnd = wait_for(lambda: window_for(receipt["pid"]), 40, "native SDL window")
        profile = Path(receipt["profile"]); saves = profile / "user/signal-frontier"
        if native_state(saves / filename) != expected_state:
            raise RuntimeError("launcher changed the restored native save")
        if lock_probe:
            blocked = evidence / "simultaneous-save-rejection.json"
            attempted = subprocess.run(launcher_command(launcher, home, blocked, "--mode", "validate", "--variant", "modlab", "--slot", "parity"), timeout=75, check=False)
            failure = read(blocked)
            if attempted.returncode == 0 or "already open" not in failure.get("error", ""):
                raise RuntimeError("concurrent selected-save writer was not rejected")
        log = profile / "user/openxcom.log"
        def healthy_loaded():
            text = log.read_text(encoding="utf-8", errors="replace") if log.exists() else ""
            fatal = [line for line in text.splitlines() if "[FATAL]" in line]
            if fatal:
                raise RuntimeError("actual native engine failure: " + fatal[0])
            return "Loading ended." in text
        wait_for(healthy_loaded, 60, "native resources loaded")
        # Source contracts: Options.cpp F12 screenshot / F5 quicksave;
        # Screen.cpp writes getMasterUserFolder()/screenNNN.png.
        time.sleep(2); capture_window(hwnd, evidence / (variant + "-desktop-before.png")); healthy_loaded(); key(hwnd, 0x7B)
        shot = wait_for(lambda: healthy_loaded() and next(iter(sorted(saves.glob("screen*.png"))), None), 15, "engine-generated screenshot")
        image = Image.open(shot); image.load()
        if len(image.convert("RGB").getcolors(image.width * image.height) or []) < 20:
            raise RuntimeError("native screenshot is blank")
        shutil.copyfile(shot, evidence / (variant + "-geoscape.png"))
        quick = saves / "_quick_.asav"
        before = quick.stat().st_mtime_ns if quick.exists() else None
        key(hwnd, 0x74)
        wait_for(lambda: healthy_loaded() and quick.exists() and quick.stat().st_mtime_ns != before, 20, "native F5 quicksave")
        state = native_state(quick)
        if state != expected_state:
            raise RuntimeError("base or funds changed across native save/load parity probe")
        shutil.copyfile(quick, evidence / (variant + "-native-quick.asav"))
        user32.PostMessageW(hwnd, 0x10, 0, 0)
        process.wait(timeout=45)
        if process.returncode != 0:
            raise RuntimeError("launcher or native engine did not exit normally")
        receipt = read(result_path)
        if receipt.get("status") != "exited" or receipt.get("exit_code") != 0 or not receipt.get("save_version"):
            raise RuntimeError("native exit did not commit a save version")
        if receipt["engine_warning_error_lines"]:
            raise RuntimeError("native GUI run contains engine warnings/errors")
        current = read(home / "saves/signal-frontier/parity/current.json")["version"]
        version = home / "saves/signal-frontier/parity/versions" / current
        if current != receipt["save_version"] or sha(version / "_quick_.asav") != sha(quick):
            raise RuntimeError("shared save store did not preserve actual native bytes")
        if variant == "modlab":
            trace = [json.loads(line) for line in (Path(receipt["diagnostics"]) / "compile-trace.jsonl").read_text().splitlines()]
            if [r["sequence"] for r in trace] != list(range(1, len(trace) + 1)):
                raise RuntimeError("normal ModLab run emitted an incomplete observer sequence")
            if any(r["correlation_id"] != receipt["correlation_id"] for r in trace):
                raise RuntimeError("normal ModLab correlation changed")
            if not any(r.get("phase") == "Game::loadMods" and r.get("kind") == "phase-end" and r.get("outcome") == "success" for r in trace):
                raise RuntimeError("normal ModLab loader trace is not complete")
        return receipt
    finally:
        if receipt:
            live = Path(receipt["profile"])
            if (live / "user/openxcom.log").exists():
                shutil.copyfile(live / "user/openxcom.log", evidence / (variant + "-live-engine.log"))
            save_dir = live / "user/signal-frontier"
            if save_dir.exists():
                shutil.copytree(save_dir, evidence / (variant + "-live-native-files"), dirs_exist_ok=True)
            hwnd = window_for(receipt["pid"])
            if hwnd:
                capture_window(hwnd, evidence / (variant + "-desktop-final.png"))
        if process.poll() is None: process.kill(); process.wait()
        if receipt and Path(receipt["diagnostics"]).exists():
            shutil.copytree(receipt["diagnostics"], evidence / (variant + "-diagnostics"), dirs_exist_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--baseline", type=Path, required=True)
    args = parser.parse_args()
    work = args.work.resolve(); evidence = work / "evidence"; evidence.mkdir(exist_ok=True)
    lock = read(Path(__file__).parent / "inputs.lock.json")
    if sha(args.baseline) != lock["native_save_probe"]["sha256"]:
        raise RuntimeError("native baseline save hash changed")
    expected_state = native_state(args.baseline)
    installed = work / "installed-preview"
    call([str(work / "oxce-signal-frontier-setup-x64.exe"), "/S", "/D=" + str(installed)])
    launcher = installed / "Launcher.exe"
    if sha(launcher) != sha(work / "OXCE-SignalFrontier/Launcher.exe"):
        raise RuntimeError("installer did not copy the compiled launcher")
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\SemperSupra\OXCE-SignalFrontier") as registry:
        registered, _ = winreg.QueryValueEx(registry, "InstallPath")
        if Path(registered) != installed: raise RuntimeError("per-user install registry path differs")
    home = work / "isolated-user-state"; home.mkdir()
    (home / "preserve-on-uninstall.txt").write_text("retain native user state\n")
    capture_launcher(launcher, home, evidence)
    validation = evidence / "installed-loader-session.json"
    call(launcher_command(launcher, home, validation, "--mode", "validate", "--variant", "modlab", "--slot", "loader"))
    loader_receipt = read(validation)
    if loader_receipt.get("native_loader") != "PASS": raise RuntimeError("installed ModLab loader did not pass")
    shutil.copytree(loader_receipt["diagnostics"], evidence / "installed-loader-diagnostics")
    imported = evidence / "native-import.json"
    call(launcher_command(launcher, home, imported, "--mode", "import", "--slot", "parity", "--file", str(args.baseline)))
    initial_version = read(imported)["save_version"]
    initial_file = home / "saves/signal-frontier/parity/versions" / initial_version / args.baseline.name
    if sha(initial_file) != sha(args.baseline): raise RuntimeError("import changed native bytes")
    stock = run_engine("stock", launcher, home, evidence, args.baseline.name, expected_state, True)
    modlab = run_engine("modlab", launcher, home, evidence, "_quick_.asav", expected_state, False)
    versions = sorted((home / "saves/signal-frontier/parity/versions").iterdir())
    if len(versions) != 3 or sha(initial_file) != sha(args.baseline):
        raise RuntimeError("save history failed to preserve the original and both native revisions")
    shutil.copytree(home / "saves", evidence / "save-history")
    before_uninstall = {p.relative_to(home).as_posix(): sha(p) for p in home.rglob("*") if p.is_file()}
    call([str(installed / "Uninstall.exe"), "/S", "_?=" + str(installed)])
    if launcher.exists(): raise RuntimeError("uninstaller left the installed launcher")
    after_uninstall = {p.relative_to(home).as_posix(): sha(p) for p in home.rglob("*") if p.is_file()}
    if before_uninstall != after_uninstall: raise RuntimeError("uninstall changed retained native user state")
    write(evidence / "acceptance.json", dict(
        format="oxce/native-suite-acceptance/v1", installer="PASS_PER_USER", launcher_window="PASS_CAPTURED",
        installed_modlab_loader="PASS", loader_error_lines=loader_receipt["engine_warning_error_lines"],
        stock_native_load_save="PASS", modlab_native_load_save="PASS", base_funds_parity="PASS",
        concurrent_selected_save="REJECTED", native_save_versions=len(versions),
        uninstall="PASS_USER_STATE_RETAINED", windows_target="Windows Server 2022 CI", windows_11="NOT_RUN",
        audio_driver="SDL native dummy", audible_audio="NOT_TESTED", first_mission="BLOCKED",
        game_sha256=lock["game"]["archive_sha256"], stock=stock, modlab=modlab))
    print("Actual installed Windows launcher, native save/load and uninstall probe PASS", flush=True)


if __name__ == "__main__":
    main()
