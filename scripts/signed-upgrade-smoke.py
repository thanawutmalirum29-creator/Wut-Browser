#!/usr/bin/env python3
"""Exercise published-to-candidate production install-r using only the bundled fixture UI.

Requires a fresh disposable emulator. No test APK, run-as, WebView debugging, JavaScript
injection, app-data clearing, or TLS exceptions are used. Every missing UI/state check fails.
"""
import argparse
import hashlib
import json
import re
import subprocess
import time
import uuid
from pathlib import Path
from xml.etree import ElementTree as ET


PACKAGE = "dev.wut.browser"
COMPONENT = f"{PACKAGE}/.MainActivity"
FIXTURE = "https://appassets.androidplatform.net/test/index.html"
STORAGE_KEYS = ("local", "cookie", "indexed", "cache")


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


class Device:
    def __init__(self, output):
        self.output = output
        self.serial = subprocess.check_output(["adb", "get-serialno"], text=True).strip()
        require(self.serial.startswith("emulator-"), "Signed upgrade smoke requires a disposable emulator")
        require(self.adb("shell", "getprop", "ro.kernel.qemu").strip() == "1", "Physical devices are not accepted")
        self.last_xml = ""

    def adb(self, *args, check=True, timeout=45):
        result = subprocess.run(["adb", "-s", self.serial, *map(str, args)], capture_output=True,
                                text=True, check=check, timeout=timeout)
        return result.stdout

    def tree(self):
        # Animation does not make storage readiness: wait on the specific fixture text below.
        self.adb("shell", "uiautomator", "dump", "--compressed", "/sdcard/wut-signed-upgrade.xml", timeout=20)
        self.last_xml = self.adb("exec-out", "cat", "/sdcard/wut-signed-upgrade.xml")
        return ET.fromstring(self.last_xml)

    def snapshot(self, name):
        self.tree()
        (self.output / f"{name}.xml").write_text(self.last_xml)
        result = subprocess.run(["adb", "-s", self.serial, "exec-out", "screencap", "-p"],
                                capture_output=True, check=True, timeout=15)
        require(result.stdout.startswith(b"\x89PNG\r\n\x1a\n"), "Device screenshot is not a PNG")
        (self.output / f"{name}.png").write_bytes(result.stdout)

    @staticmethod
    def text(node):
        return node.get("text", "") or node.get("content-desc", "")

    @staticmethod
    def bounds(node):
        match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        return tuple(map(int, match.groups())) if match else (0, 0, 0, 0)

    def tap(self, node):
        left, top, right, bottom = self.bounds(node)
        require(right > left and bottom > top, "UI target has no visible bounds")
        self.adb("shell", "input", "tap", (left + right) // 2, (top + bottom) // 2)

    def find(self, labels, *, scroll=False, timeout=35):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            tree = self.tree()
            for node in tree.iter("node"):
                left, top, right, bottom = self.bounds(node)
                if self.text(node) in labels and right > left and bottom > top:
                    return node
            if scroll:
                webviews = [node for node in tree.iter("node") if node.get("class") == "android.webkit.WebView"]
                # Scrolling is restricted to the owned fixture, never the initially loaded game.
                require(FIXTURE in self.last_xml and webviews, "Owned local fixture is not displayed")
                left, top, right, bottom = self.bounds(webviews[0])
                self.adb("shell", "input", "swipe", (left + right) // 2,
                         top + (bottom - top) * 3 // 4, (left + right) // 2,
                         top + (bottom - top) // 3, 350)
            time.sleep(0.5)
        raise RuntimeError(f"Required visible UI target did not appear: {sorted(labels)}")

    def launch(self):
        self.adb("shell", "am", "start", "-W", "-n", COMPONENT)

    def fixture_top(self):
        deadline = time.monotonic() + 35
        while time.monotonic() < deadline:
            tree = self.tree()
            webview = next((node for node in tree.iter("node") if node.get("class") == "android.webkit.WebView"), None)
            if FIXTURE in self.last_xml and webview is not None:
                left, top, right, bottom = self.bounds(webview)
                for _ in range(12):
                    self.adb("shell", "input", "swipe", (left + right) // 2,
                             top + (bottom - top) // 4, (left + right) // 2,
                             top + (bottom - top) * 4 // 5, 200)
                return
            time.sleep(0.5)
        raise RuntimeError("The selected bundled fixture tab was not restored")

    def version(self, expected):
        details = self.adb("shell", "dumpsys", "package", PACKAGE)
        package = re.search(r"(?ms)^\s*Package \[dev\.wut\.browser\].*?(?=^\s*Package \[|\Z)", details)
        require(package is not None, "Installed Wut package details are missing")
        match = re.search(r"\bversionCode=(\d+)\b", package[0])
        require(match is not None and int(match[1]) == expected, f"Installed versionCode is not {expected}")
        flags = re.findall(r"(?m)^\s*(?:pkgFlags|flags)=\[([^\]]*)\]", package[0])
        require(flags, "Installed application flags could not be verified")
        require(all("DEBUGGABLE" not in value.split() for value in flags),
                "Installed production APK unexpectedly allows debugging")
        return details

    def marker(self, expected, phase):
        # Restored scroll position may put Read marker above the viewport. Start from the
        # same owned page's top; never create a replacement tab to mask metadata loss.
        self.fixture_top()
        self.tap(self.find({"Read marker"}, scroll=True))
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            tree = self.tree()
            text = "\n".join(self.text(node) for node in tree.iter("node"))
            values = dict(re.findall(r'"(local|cookie|indexed|cache)"\s*:\s*"([^"\n]*)"', text))
            if all(values.get(key) == expected for key in STORAGE_KEYS):
                self.snapshot(phase)
                return {key: values[key] for key in STORAGE_KEYS}
            # The rendered JSON may be just below the controls on a small display.
            if not values:
                webview = next((node for node in tree.iter("node") if node.get("class") == "android.webkit.WebView"), None)
                require(webview is not None and FIXTURE in self.last_xml, "Fixture disappeared during marker read")
                left, top, right, bottom = self.bounds(webview)
                self.adb("shell", "input", "swipe", (left + right) // 2,
                         top + (bottom - top) * 3 // 4, (left + right) // 2,
                         top + (bottom - top) // 2, 250)
            time.sleep(0.5)
        raise RuntimeError(f"Four persisted storage markers were not visible/matching in {phase}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    marker = "signed-upgrade-" + uuid.uuid4().hex
    result = {"status": "running", "baselineApkSha256": hashlib.sha256(args.baseline.read_bytes()).hexdigest(),
              "candidateApkSha256": hashlib.sha256(args.candidate.read_bytes()).hexdigest(),
              "beforeVersionCode": 2, "afterVersionCode": 3, "marker": marker,
              "scope": "Production signed APKs, default-profile bundled fixture, actual adb install-r; no login or gameplay",
              "seedSettleSeconds": 35, "backgroundSettleSeconds": 5,
              "startedEpochMs": int(time.time() * 1000)}
    device = None
    try:
        device = Device(args.output)
        require(not device.adb("shell", "pm", "path", PACKAGE, check=False).strip(),
                "Emulator must be fresh; refusing to remove any existing Wut installation")
        # The local fixture needs no network. Keep the default first-launch game request offline.
        device.adb("shell", "svc", "wifi", "disable")
        device.adb("shell", "svc", "data", "disable")
        result["androidApi"] = int(device.adb("shell", "getprop", "ro.build.version.sdk").strip())
        result["physicalDevice"] = False
        (args.output / "device.txt").write_text(device.adb("shell", "getprop", "ro.build.fingerprint"))
        (args.output / "webview-provider.txt").write_text(device.adb("shell", "dumpsys", "webviewupdate"))
        installed = device.adb("install", str(args.baseline.resolve()), timeout=90)
        require("Success" in installed, "Published production baseline installation failed")
        (args.output / "baseline-package.txt").write_text(device.version(2))
        device.launch()
        device.tap(device.find({"Menu", "เมนู"}))
        device.tap(device.find({"Open local test lab", "เปิดเว็บทดสอบในเครื่อง"}))
        device.find({"Proof, on your device."})
        field = device.find({"profile-A"}, scroll=True)
        require(field.get("class") == "android.widget.EditText", "Fixture marker input is not editable")
        device.tap(field)
        device.adb("shell", "input", "keyevent", 123, *([67] * 80))
        device.adb("shell", "input", "text", marker)
        device.adb("shell", "input", "keyevent", 4)
        device.tap(device.find({"Write local storage, cookie, IndexedDB, cache"}, scroll=True))
        result["seedStorage"] = device.marker(marker, "baseline-seeded")
        # This deliberately documents a normal persistence grace period; it is not a power-loss guarantee.
        for _ in range(35):
            time.sleep(1)
        device.adb("shell", "input", "keyevent", 3)
        time.sleep(5)
        device.adb("shell", "am", "force-stop", PACKAGE)
        device.launch()
        result["baselineRestartStorage"] = device.marker(marker, "baseline-restarted")
        device.adb("shell", "input", "keyevent", 3)
        time.sleep(5)
        installed = device.adb("install", "-r", str(args.candidate.resolve()), timeout=90)
        (args.output / "install-r.txt").write_text(installed)
        require("Success" in installed, "Production signed in-place update failed")
        (args.output / "candidate-package.txt").write_text(device.version(3))
        device.launch()
        result["upgradedStorage"] = device.marker(marker, "candidate-restored")
        result["status"] = "passed"
        result["selectedFixtureTabRestored"] = True
        result["uninstallOrDataClearBetweenVersions"] = False
    except Exception as error:
        result["status"] = "failed"
        result["error"] = f"{type(error).__name__}: {error}"
        if device is not None:
            try:
                device.snapshot("failure")
            except Exception:
                (args.output / "last-observed.xml").write_text(device.last_xml)
        raise
    finally:
        result["finishedEpochMs"] = int(time.time() * 1000)
        (args.output / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
