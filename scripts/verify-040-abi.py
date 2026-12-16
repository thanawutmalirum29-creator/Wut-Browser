"""Run after the signed retail upgrade, reusing only that test's disposable emulator."""
import importlib
import json
from pathlib import Path
import time

smoke = importlib.import_module("signed-upgrade-smoke")
result = json.loads(Path("abi-results/result.json").read_text())
smoke.require(result["status"] == "passed", "No verified baseline")
d = smoke.Device(Path("abi-repeat"))
try:
    d.prepare_capture()
    for phase, apk in [("return-universal", "universal.apk"), ("return-abi", "slice.apk")]:
        d.version(16)
        d.adb("shell", "input", "keyevent", 3)
        time.sleep(5)
        smoke.require("Success" in d.adb("install", "-r", apk, timeout=90), "Install-r failed")
        d.version(16)
        d.launch()
        d.select_saved_fixture(phase+"-blank")
        d.marker(result["marker"], phase, require_unread=True)
        print(phase, "PASS", smoke.STORAGE_KEYS)
finally:
    d.close()
