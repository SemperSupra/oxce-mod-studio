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
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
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
user32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
user32.SetCursorPos.argtypes = [ctypes.c_int, ctypes.c_int]
user32.GetKeyState.argtypes = [ctypes.c_int]
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
user32.GetForegroundWindow.restype = wintypes.HWND
user32.SystemParametersInfoW.argtypes = [wintypes.UINT, wintypes.UINT, ctypes.c_void_p, wintypes.UINT]
user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
user32.WindowFromPoint.argtypes = [wintypes.POINT]
user32.WindowFromPoint.restype = wintypes.HWND
user32.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
user32.GetAncestor.restype = wintypes.HWND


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


def place_visible_window(hwnd, evidence, label):
    # Windows cascades successive SDL windows. A native F12 capture includes
    # pixels even when the real window's bottom row lies under the taskbar.
    # Move the existing window without resizing it, then prove all native
    # controls lie within the desktop work area before sending pointer input.
    work = wintypes.RECT(); window = wintypes.RECT()
    if not user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(work), 0):
        raise ctypes.WinError(ctypes.get_last_error())
    user32.GetWindowRect(hwnd, ctypes.byref(window))
    if window.right - window.left > work.right - work.left or window.bottom - window.top > work.bottom - work.top:
        raise RuntimeError("native SDL window does not fit the desktop work area")
    if not user32.SetWindowPos(hwnd, None, work.left, work.top, 0, 0, 0x0001 | 0x0004):
        raise ctypes.WinError(ctypes.get_last_error())
    time.sleep(0.3)
    user32.GetWindowRect(hwnd, ctypes.byref(window))
    if not (work.left <= window.left < window.right <= work.right and work.top <= window.top < window.bottom <= work.bottom):
        raise RuntimeError("native SDL window remains partly outside the desktop work area")
    write(evidence / (label + "-desktop-bounds.json"), {
        "work_area": [work.left, work.top, work.right, work.bottom],
        "window": [window.left, window.top, window.right, window.bottom],
        "placement": "actual window moved without resizing"})


def click(hwnd, x, y):
    """Use pinned stock 320x200 logical coordinates on the actual SDL client."""
    user32.SetForegroundWindow(hwnd)
    if user32.GetForegroundWindow() != hwnd:
        raise RuntimeError("native target did not become the foreground window")
    rect = wintypes.RECT(); user32.GetClientRect(hwnd, ctypes.byref(rect))
    if (rect.right, rect.bottom) != (960, 600):
        raise RuntimeError("unexpected SDL viewport for source-coordinate probe")
    point = wintypes.POINT(round(x * 3), round(y * 3))
    if not user32.ClientToScreen(hwnd, ctypes.byref(point)):
        raise ctypes.WinError(ctypes.get_last_error())
    target = user32.WindowFromPoint(point)
    if not target or user32.GetAncestor(target, 2) != hwnd:
        raise RuntimeError("native pointer target is occluded by another desktop window")
    user32.SetCursorPos(point.x, point.y)
    time.sleep(0.1)
    for flags in (0x0002, 0x0004):
        event = Input(type=0, data=InputUnion(mi=MouseInput(dwFlags=flags)))
        if user32.SendInput(1, ctypes.byref(event), ctypes.sizeof(Input)) != 1:
            raise ctypes.WinError(ctypes.get_last_error())
        time.sleep(0.1)


def native_time(path):
    header = next(yaml.safe_load_all(path.read_text(encoding="utf-8-sig")))
    stamp = header["time"]
    return datetime.datetime(*(stamp[k] for k in ("year", "month", "day", "hour", "minute", "second")))


def _screen_kind_from_label(label):
    if label.endswith("-options-defaults-confirmation"):
        return "options-confirmation"
    if "-options-" in label:
        return "options"
    for suffix, kind in (
        ("-after-menu-load", "geoscape"),
        ("-after-options", "geoscape"),
        ("-returned-geoscape", "geoscape"),
        ("-geoscape", "geoscape"),
        ("-pause-before-settings", "pause"),
        ("-pause-after-settings", "pause"),
        ("-pause", "pause"),
        ("-save-list", "save-list"),
        ("-save-name", "save-name"),
        ("-load-list", "load-list"),
        ("-restored-audio", "options"),
    ):
        if label.endswith(suffix):
            return kind
    raise ValueError("unknown native screenshot state for label: " + label)


def verify_native_screenshot(image, state_kind, label=""):
    """Verify 320x200@3x native rendering and state-specific UI geometry."""
    if image.size != (960, 600):
        raise RuntimeError("unexpected native screenshot size for " + label)
    rgb = image.convert("RGB")
    total_colors = len(rgb.getcolors(rgb.width * rgb.height) or [])
    if total_colors < 10:
        raise RuntimeError("blank or near-blank native screenshot " + label)
    px = rgb.load()
    for by in range(0, 600, 3):
        for bx in range(0, 960, 3):
            c = px[bx, by]
            if (
                px[bx + 1, by] != c or px[bx + 2, by] != c
                or px[bx, by + 1] != c or px[bx + 1, by + 1] != c or px[bx + 2, by + 1] != c
                or px[bx, by + 2] != c or px[bx + 1, by + 2] != c or px[bx + 2, by + 2] != c
            ):
                raise RuntimeError("occluded or non-native 3x3 grid in screenshot " + label)

    def region_colors(x0, y0, x1, y1):
        return len({px[x * 3, y * 3] for y in range(y0, y1) for x in range(x0, x1)})

    top_border = region_colors(2, 0, 318, 1)
    bot_border = region_colors(2, 199, 318, 200)
    left_border = region_colors(0, 2, 1, 198)
    pause_top = region_colors(25, 22, 230, 23)
    pause_box = region_colors(38, 52, 218, 92)
    center = region_colors(60, 40, 200, 160)
    title = region_colors(60, 6, 260, 24)
    left_btn = region_colors(60, 176, 90, 184)
    right_btn = region_colors(180, 176, 260, 184)
    gap = region_colors(145, 176, 175, 184)

    if state_kind == "geoscape":
        if total_colors < 40 or top_border <= 1 or pause_top <= 1 or pause_box < 20 or center < 30:
            raise RuntimeError("native screenshot did not match geoscape state: " + label)
    elif state_kind == "pause":
        if top_border <= 1 or pause_top != 1 or not (4 <= pause_box < 20):
            raise RuntimeError("native screenshot did not match pause modal state: " + label)
    elif state_kind in ("save-list", "save-name", "load-list"):
        if (top_border, bot_border, left_border) != (1, 1, 1):
            raise RuntimeError("native save/load screenshot missing full-screen window border: " + label)
        if title < 4 or left_btn < 4 or right_btn < 4 or gap > 2:
            raise RuntimeError("native screenshot did not match save/load list layout: " + label)
        if state_kind == "save-name" and region_colors(16, 42, 100, 50) < 4:
            raise RuntimeError("native save-name screenshot missing typed name input: " + label)
    elif state_kind in ("options", "options-confirmation"):
        if (top_border, bot_border, left_border) != (1, 1, 1):
            raise RuntimeError("native options screenshot missing full-screen window border: " + label)
        if title < 4 or gap < 4:
            raise RuntimeError("native screenshot did not match options layout: " + label)
        modal_top = region_colors(50, 50, 270, 51)
        modal_bot = region_colors(50, 149, 270, 150)
        if state_kind == "options-confirmation":
            if modal_top != 1 or modal_bot != 1:
                raise RuntimeError("native options-defaults-confirmation missing modal border: " + label)
        elif modal_top == 1 and modal_bot == 1:
            raise RuntimeError("unexpected modal overlay on native options screen: " + label)
    else:
        raise ValueError("unsupported native screenshot state kind: " + state_kind)


def native_snapshot(hwnd, saves, evidence, label, healthy, state_kind=None):
    healthy(); existing = set(saves.glob("screen*.png"))
    key(hwnd, 0x7B)
    shot = wait_for(lambda: healthy() and next(iter(sorted(set(saves.glob("screen*.png")) - existing)), None), 15, "native screenshot " + label)
    image = Image.open(shot); image.load()
    verify_native_screenshot(image, state_kind or _screen_kind_from_label(label), label)
    shutil.copyfile(shot, evidence / (label + ".png"))
    return shot


def native_quick_save(hwnd, saves, healthy):
    quick = saves / "_quick_.asav"
    before = quick.stat().st_mtime_ns if quick.exists() else None
    key(hwnd, 0x74)
    wait_for(lambda: healthy() and quick.exists() and quick.stat().st_mtime_ns != before, 20, "native F5 quicksave")
    return quick


def player_menu_journey(hwnd, profile, evidence, label, expected_state, healthy, target_music):
    """Normal stock UI only: named save/load, settings pages and volume write."""
    saves = profile / "user/signal-frontier"
    config = profile / "config/options.cfg"
    def snap(name):
        time.sleep(0.4)
        return native_snapshot(hwnd, saves, evidence, label + "-" + name, healthy)
    def press(x, y):
        click(hwnd, x, y); time.sleep(0.35); healthy()

    # PauseState: x20, load(38,52), save(38,74), options(38,122).
    # ListSaveState adds the new-save row at TextList(288,112,8,42).
    key(hwnd, 0x1B); snap("pause")
    press(128, 83); snap("save-list")
    press(80, 46)
    if user32.GetKeyState(0x14) & 1:
        key(hwnd, 0x14)
    name = label.replace("-", "") + "menu"
    for letter in name:
        key(hwnd, ord(letter.upper()))
    snap("save-name")
    key(hwnd, 0x0D)
    manual = saves / (name + ".sav")
    wait_for(lambda: healthy() and manual.exists(), 20, "native named save")
    if native_state(manual) != expected_state:
        raise RuntimeError("native named save changed base or funds")
    manual_time = native_time(manual)
    shutil.copyfile(manual, evidence / (label + "-menu-save.sav"))

    # Establish a later native time so loading the menu save proves rollback.
    # No save bytes, clocks or campaign state are injected by this probe.
    time.sleep(3)
    before_load = native_quick_save(hwnd, saves, healthy)
    later_time = native_time(before_load)
    shutil.copyfile(before_load, evidence / (label + "-before-menu-load.asav"))
    if later_time <= manual_time:
        raise RuntimeError("native clock did not advance before menu load")
    key(hwnd, 0x1B); time.sleep(0.4); press(128, 61); snap("load-list")
    # Fresh selected set has exactly one reserved quicksave. Stock sorts these
    # first, then non-reserved saves by descending mtime (Options default).
    cfg = yaml.safe_load(config.read_text(encoding="utf-8-sig"))["options"]
    if cfg.get("saveOrder", 3) != 3:
        raise RuntimeError("unexpected native save-list sort order")
    non_reserved = [p for p in saves.iterdir() if p.suffix in (".sav", ".asav") and p.name != "_quick_.asav"]
    if max(non_reserved, key=lambda p: p.stat().st_mtime_ns) != manual:
        raise RuntimeError("named save is not the first non-reserved native row")
    press(80, 54)
    time.sleep(0.4)
    after_load = native_quick_save(hwnd, saves, healthy)
    loaded_time = native_time(after_load)
    if not manual_time <= loaded_time < later_time or native_state(after_load) != expected_state:
        raise RuntimeError("normal menu load did not restore the named native save")
    shutil.copyfile(after_load, evidence / (label + "-after-menu-load.asav"))
    snap("after-menu-load")

    # OptionsBaseState and each Options*State define these tab/button positions.
    key(hwnd, 0x1B); time.sleep(0.4); press(128, 131); snap("options-geoscape")
    press(48, 16); snap("options-video")
    press(48, 36); snap("options-audio-before")
    # Slider minX102/maxX180, button width10, range0..128. Outside the knob,
    # cursor146 gives64; cursor97 clamps to0. Both start at stock default84.
    press(146 if target_music == 64 else 97, 26)
    press(146, 58)
    snap("options-audio-changed")
    press(48, 56); snap("options-controls-oxc")
    press(203, 16); snap("options-controls-oxce")
    press(48, 96); snap("options-battlescape-settings")
    press(48, 116); snap("options-advanced-oxc")
    press(203, 16); snap("options-advanced-oxce")
    press(48, 136); snap("options-folders")
    press(262, 184); snap("options-defaults-confirmation")
    press(230, 131)  # No: preserve all chosen settings.
    press(58, 184)   # OK: actual Options::save and return to Geoscape.
    options = yaml.safe_load(config.read_text(encoding="utf-8-sig"))["options"]
    if options.get("musicVolume") != target_music or options.get("soundVolume") != 64:
        raise RuntimeError("actual audio controls did not persist native volume values")
    shutil.copyfile(config, evidence / (label + "-native-options.cfg"))
    snap("after-options")
    write(evidence / (label + "-menu-acceptance.json"), {
        "format": "oxce/native-menu-acceptance/v1", "native_manual_save": manual.name,
        "manual_save_sha256": sha(manual), "manual_time": manual_time.isoformat(),
        "later_time": later_time.isoformat(), "loaded_time": loaded_time.isoformat(),
        "native_menu_time_rollback": "PASS", "base_funds_parity": "PASS",
        "settings_tabs": ["geoscape", "video", "audio", "controls-oxc", "controls-oxce", "battlescape-settings", "advanced-oxc", "advanced-oxce", "folders"],
        "restore_defaults": "OPENED_AND_CANCELLED", "musicVolume": options["musicVolume"],
        "soundVolume": options["soundVolume"], "audible_audio": "NOT_TESTED",
        "first_mission": "BLOCKED"})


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


def run_engine(variant, launcher, home, evidence, filename, expected_state, lock_probe, *, label=None, menus=False, expected_music=None):
    label = label or variant
    result_path = evidence / (label + "-session.json")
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
        time.sleep(2); place_visible_window(hwnd, evidence, label)
        capture_window(hwnd, evidence / (label + "-desktop-before.png"))
        native_snapshot(hwnd, saves, evidence, label + "-geoscape", healthy_loaded)
        config = profile / "config/options.cfg"
        initial_options = yaml.safe_load(config.read_text(encoding="utf-8-sig"))["options"]
        if expected_music is not None and initial_options.get("musicVolume", 84) != expected_music:
            raise RuntimeError("separate or restored native music setting differs")
        if menus:
            player_menu_journey(hwnd, profile, evidence, label, expected_state, healthy_loaded, 64 if variant == "stock" else 0)
        elif expected_music == 64:
            # A second stock process observes its own retained volume after a
            # ModLab process wrote a different value in its separate settings.
            key(hwnd, 0x1B); time.sleep(0.5)
            pause_before = native_snapshot(hwnd, saves, evidence, label + "-pause-before-settings", healthy_loaded)
            click(hwnd, 128, 131)
            time.sleep(0.5); click(hwnd, 48, 36); time.sleep(0.5)
            native_snapshot(hwnd, saves, evidence, label + "-restored-audio", healthy_loaded)
            click(hwnd, 160, 184); time.sleep(0.5)
            pause_after = native_snapshot(hwnd, saves, evidence, label + "-pause-after-settings", healthy_loaded)
            # OptionsBaseState::btnCancelClick pops only the options state;
            # PauseState::btnCancelClick at (38,150,180,18) then pops Pause.
            # Preserve both native images and prove the expected intermediate
            # state before clicking its explicit Cancel. A prior Escape-only
            # transition left this modal open and correctly timed out on F5.
            menu_box = (38 * 3, 52 * 3, 218 * 3, 92 * 3)
            before_pixels = list(Image.open(pause_before).convert("RGB").crop(menu_box).getdata())
            after_pixels = list(Image.open(pause_after).convert("RGB").crop(menu_box).getdata())
            difference = sum(a != b for a, b in zip(before_pixels, after_pixels))
            # The native software cursor may occupy a few pixels of a button.
            if difference > 300:
                raise RuntimeError("options Cancel did not return to the captured Pause menu")
            click(hwnd, 128, 159); time.sleep(0.5)
            returned = native_snapshot(hwnd, saves, evidence, label + "-returned-geoscape", healthy_loaded)
            returned_pixels = list(Image.open(returned).convert("RGB").crop(menu_box).getdata())
            if sum(a != b for a, b in zip(after_pixels, returned_pixels)) < 10000:
                raise RuntimeError("Pause Cancel did not remove the native modal")
        quick = native_quick_save(hwnd, saves, healthy_loaded)
        state = native_state(quick)
        if state != expected_state:
            raise RuntimeError("base or funds changed across native save/load parity probe")
        shutil.copyfile(quick, evidence / (label + "-native-quick.asav"))
        user32.PostMessageW(hwnd, 0x10, 0, 0)
        process.wait(timeout=45)
        if process.returncode != 0:
            raise RuntimeError("launcher or native engine did not exit normally")
        receipt = read(result_path)
        if receipt.get("status") != "exited" or receipt.get("exit_code") != 0 or not receipt.get("save_version"):
            raise RuntimeError("native exit did not commit a save version")
        issues = [match.groups() for line in log.read_text(encoding="utf-8", errors="replace").splitlines()
                  if (match := re.search(r"\[(WARN|WARNING|ERROR|FATAL)\]\s*(.*)$", line))]
        if receipt["engine_warning_error_lines"] != len(issues):
            raise RuntimeError("launcher did not count the actual native warning/error lines")
        # Stock OptionsVideoState.cpp:80-102 logs this when SDL_ListModes returns
        # no enumerated fullscreen list (NULL or the all-modes sentinel), and
        # hides its preset arrows. The Windows CI capture proves manual size
        # fields remain visible; this does not establish recipient display modes.
        expected_mode_warning = ("WARN", "Couldn't get display resolutions")
        if any(issue != expected_mode_warning for issue in issues) or len(issues) > (1 if menus else 0):
            raise RuntimeError("native GUI run contains an unclassified warning/error")
        if receipt["engine_error_fatal_lines"] or receipt["engine_warning_lines"] != len(issues):
            raise RuntimeError("native issue-severity counters disagree")
        write(evidence / (label + "-log-classification.json"), {
            "warning_lines": len(issues), "error_fatal_lines": 0,
            "classification": "NATIVE_FULLSCREEN_MODE_ENUMERATION_WARNING" if issues else "NO_WARNING_ERROR_FATAL",
            "exact_messages": [issue[1] for issue in issues],
            "source": "MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d:src/Menu/OptionsVideoState.cpp:80-102",
            "recipient_windows_11_display_modes": "NOT_TESTED"})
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
                shutil.copyfile(live / "user/openxcom.log", evidence / (label + "-live-engine.log"))
            if (live / "config/options.cfg").exists():
                shutil.copyfile(live / "config/options.cfg", evidence / (label + "-final-options.cfg"))
            save_dir = live / "user/signal-frontier"
            if save_dir.exists():
                shutil.copytree(save_dir, evidence / (label + "-live-native-files"), dirs_exist_ok=True)
            hwnd = window_for(receipt["pid"])
            if hwnd:
                capture_window(hwnd, evidence / (label + "-desktop-final.png"))
        if process.poll() is None: process.kill(); process.wait()
        if receipt and Path(receipt["diagnostics"]).exists():
            shutil.copytree(receipt["diagnostics"], evidence / (label + "-diagnostics"), dirs_exist_ok=True)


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
    stock = run_engine("stock", launcher, home, evidence, args.baseline.name, expected_state, True, menus=True, expected_music=84)
    stock_settings = home / "settings/stock/parity/options.cfg"
    stock_settings_sha = sha(stock_settings)
    modlab = run_engine("modlab", launcher, home, evidence, "_quick_.asav", expected_state, False, menus=True, expected_music=84)
    if sha(stock_settings) != stock_settings_sha:
        raise RuntimeError("ModLab changed the separate stock settings")
    stock_reopen = run_engine("stock", launcher, home, evidence, "_quick_.asav", expected_state, False, label="stock-reopen", expected_music=64)
    modlab_settings = home / "settings/modlab/parity/options.cfg"
    if yaml.safe_load(modlab_settings.read_text(encoding="utf-8-sig"))["options"]["musicVolume"] != 0:
        raise RuntimeError("stock reopen changed the separate ModLab volume")
    shutil.copytree(home / "settings", evidence / "retained-settings")
    versions = sorted((home / "saves/signal-frontier/parity/versions").iterdir())
    if len(versions) != 4 or sha(initial_file) != sha(args.baseline):
        raise RuntimeError("save history failed to preserve the original and three native revisions")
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
        normal_pause_save_load="PASS", settings_navigation="PASS", volume_persistence="PASS",
        stock_modlab_settings_isolation="PASS", native_reopen="PASS",
        native_fullscreen_mode_warnings=stock["engine_warning_lines"] + modlab["engine_warning_lines"],
        native_gui_error_fatal_lines=0,
        concurrent_selected_save="REJECTED", native_save_versions=len(versions),
        uninstall="PASS_USER_STATE_RETAINED", windows_target="Windows Server 2022 CI", windows_11="NOT_RUN",
        audio_driver="SDL native dummy", audible_audio="NOT_TESTED", first_mission="BLOCKED",
        game_sha256=lock["game"]["archive_sha256"], stock=stock, modlab=modlab, stock_reopen=stock_reopen))
    print("Actual installed Windows launcher, native save/load and uninstall probe PASS", flush=True)


if __name__ == "__main__":
    main()
