"""Select only the previously seeded offline fixture after a blank launch."""
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=15)


for _ in range(8):
    adb("shell", "uiautomator", "dump", "/sdcard/blank-launch.xml")
    xml = adb("exec-out", "cat", "/sdcard/blank-launch.xml")
    tree = ET.fromstring(xml)
    nodes = [n for n in tree.iter("node") if n.get("package") == "dev.wut.browser"]
    tabs = [n for n in nodes if n.get("text", "").splitlines()[:1] == ["Wut Browser · Local test lab"]]
    if tabs:
        if len(tabs) != 1 or any(n.get("class") == "android.webkit.WebView" for n in nodes):
            raise SystemExit("Expected a blank launch with one saved lab tab")
        left, top, right, bottom = map(int, re.findall(r"-?\d+", tabs[0].get("bounds")))
        if not (0 <= left < right and 0 <= top < bottom):
            raise SystemExit("Lab tab not visible")
        Path("evidence/blank-launch.xml").write_bytes(xml)
        adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))
        break
    time.sleep(.5)
else:
    raise SystemExit("Saved lab tab not found")
