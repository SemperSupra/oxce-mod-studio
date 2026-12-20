"""Dismiss only Chrome's first-run prompts on the disposable test AVD."""
import re
import subprocess
import time
import xml.etree.ElementTree as ET

def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=30)

allowed = {"accept & continue", "accept and continue", "use without an account",
           "continue without an account", "no thanks", "not now", "got it"}
for _ in range(45):
    try:
        adb("shell", "uiautomator", "dump", "/sdcard/window.xml")
        root = ET.fromstring(adb("exec-out", "cat", "/sdcard/window.xml"))
        tapped = False
        for node in root.iter("node"):
            text = node.get("text", "").strip().lower()
            if node.get("package") != "com.android.chrome" or text not in allowed:
                continue
            bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
            if not bounds:
                continue
            x1, y1, x2, y2 = map(int, bounds.groups())
            adb("shell", "input", "tap", str((x1+x2)//2), str((y1+y2)//2))
            tapped = True
            break
        if not tapped and any("url_bar" in n.get("resource-id", "") for n in root.iter("node")):
            break
    except (subprocess.SubprocessError, ET.ParseError):
        pass
    time.sleep(2)
else:
    raise SystemExit("Chrome first-run UI did not reach the browser")
