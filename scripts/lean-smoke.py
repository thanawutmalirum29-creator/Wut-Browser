"""Exercise a non-debuggable Core and the actual Android confirmation UI on a disposable emulator."""
import importlib
import json
import re
import ssl
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from lean_pack import PACKAGE

smoke = importlib.import_module("signed-upgrade-smoke")
smoke.PACKAGE = PACKAGE
smoke.COMPONENT = PACKAGE + "/dev.wut.browser.MainActivity"
root = Path(sys.argv[1]).resolve()
events = []
check = smoke.require


class LabDevice(smoke.Device):
    # The Android 17 software renderer can take more than 15s to traverse the
    # keyboard tree while it is laying out. Accept only the original fresh-token dump.
    def adb(self, *args, check=True, timeout=45):
        if "WutUiDump" in args:
            timeout = 60
        return super().adb(*args, check=check, timeout=timeout)

    def find(self, labels, *, scroll=False, timeout=35):
        # The marker and read controls are below the fold. Allow enough time
        # for several fresh captures and swipes even during WebView warm-up.
        return super().find(labels, scroll=scroll, timeout=max(timeout, 150 if scroll else 75))

    def uncovered_marker(self, marker, deadline):
        return super().uncovered_marker(marker, max(deadline, time.monotonic()+75))


class Origin(BaseHTTPRequestHandler):
    def do_GET(self):
        if not re.fullmatch(r"/(video-17-x86_64|full-17-universal)\.(apk\.gz|json)", self.path):
            return self.send_error(404)
        data = (root/"origin"/self.path[1:]).read_bytes()
        index = sum(event[0] == self.path for event in events)
        offset = self.headers.get("Range")
        events.append((self.path, offset))
        print("GET", self.path, offset, flush=True)
        start = int(offset[6:-1]) if offset else 0
        video = self.path.startswith("/video")
        if video and self.path.endswith(".json") and index == 0:
            # Invalid detached signature must not lead to a payload request.
            doc = json.loads(data)
            doc["signature"] = "AAAA"
            data = json.dumps(doc).encode()
        self.send_response(206 if offset else 200)
        if offset:
            self.send_header("Content-Range", f"bytes {start}-{len(data)-1}/{len(data)}")
        # This one-request fixture closes every HTTPS connection. Announce
        # closure so the client will not reuse the receipt socket for the APK.
        self.send_header("Connection", "close")
        self.close_connection = True
        self.send_header("Content-Length", str(len(data) - start))
        self.end_headers()
        if video and self.path.endswith(".gz"):
            if index == 0:
                data = data[:262144]  # Abrupt disconnect.
            elif index == 1:
                data = data[:-1] + bytes([data[-1] ^ 1])  # Correct range, wrong content.
        self.wfile.write(data[start:])
        self.wfile.flush()


THAI = {
    "Menu": "เมนู", "Open local test lab": "เปิดเว็บทดสอบในเครื่อง",
    "Add Host video": "เพิ่มวิดีโอ Host", "Download video": "ดาวน์โหลดวิดีโอ",
    "Transfer stopped · retry": "ดาวน์โหลดหยุด · ลองอีกครั้ง",
    "Video module installed": "ติดตั้งส่วนวิดีโอแล้ว", "Install full app": "ติดตั้งแอปเต็ม",
    "Cancel": "ยกเลิก", "Install": "ติดตั้ง", "Update": "อัปเดต",
    "Use snapshots only": "ใช้ภาพนิ่งเท่านั้น",
}


def target(labels, system=False, timeout=75):
    options = {s.casefold() for label in labels for s in (label, THAI.get(label, label))}
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        tree = d.tree()
        if system and not is_lab_confirmation(tree):
            time.sleep(.5)
            continue
        for node in tree.iter("node"):
            pkg = node.get("package", "")
            ok = (pkg in ("com.google.android.packageinstaller", "com.android.packageinstaller",
                          "com.android.permissioncontroller", "com.google.android.permissioncontroller", "android")
                  if system else pkg == PACKAGE)
            if (ok and d.text(node).casefold() in options
                    and d.visible(node) and node.get("enabled") != "false"):
                return node
        if labels[0] == "Open local test lab":
            menu = [n for n in tree.iter("node") if n.get("package") == PACKAGE
                    and n.get("scrollable") == "true" and d.visible(n)]
            if menu:
                left, top, right, bottom = d.bounds(menu[-1])
                d.adb("shell", "input", "swipe", (left+right)//2, (top+3*bottom)//4,
                      (left+right)//2, (top+bottom)//2, 350)
        time.sleep(.4)
    raise RuntimeError("No enabled " + str(labels))


def click(*labels, system=False):
    print("Tap", labels[0], flush=True)
    button = target(labels, system)
    if system:
        # Wait for the window to finish entering, then read new button bounds.
        time.sleep(3)
        button = target(labels, system)
    d.tap(button)
    time.sleep(.8)


def is_lab_confirmation(tree):
    installers = ("com.google.android.packageinstaller", "com.android.packageinstaller")
    visible = [d.text(n) for n in tree.iter("node") if n.get("package") in installers and d.visible(n)]
    return ("Wut Browser · Core Lab" in visible and
            any(s.casefold() in ("update", "install", "อัปเดต", "ติดตั้ง") for s in visible))


def version(code, split):
    dump = d.adb("shell", "dumpsys", "package", PACKAGE)
    check(re.search(rf"\bversionCode={code}\b", dump) and "DEBUGGABLE" not in dump, "Wrong package/version")
    paths = d.adb("shell", "pm", "path", PACKAGE)
    check(("split_config.wutvideo.apk" in paths) == split, "Wrong installed split set")
    print("Installed code", code, "split", split, flush=True)


def restore(label):
    d.adb("shell", "am", "force-stop", PACKAGE)
    d.launch()
    d.select_saved_fixture(label+"-blank")
    d.marker(marker, label, require_unread=True)
    print("Restored tab, cookie, local storage, IndexedDB and Cache Storage", label, flush=True)


def install_app(variant, code):
    d.adb("shell", "input", "keyevent", 3)
    time.sleep(5)
    path = root/variant/"universal.apk"
    check("Success" in d.adb("install", "-r", path, timeout=120), "In-place install failed")
    version(code, False)


def wait_installed(full):
    for second in range(90):
        if full:
            if "versionCode=18 " in d.adb("shell", "dumpsys", "package", PACKAGE):
                break
        elif "split_config.wutvideo.apk" in d.adb("shell", "pm", "path", PACKAGE):
            break
        if second in (10, 30) and is_lab_confirmation(d.tree()):
            # A tap can be ignored while the system prompt is still animating.
            # Re-select only this named trial, never an unrelated window.
            click("Update", "Install", system=True)
        time.sleep(1)
    time.sleep(3)
    version(18 if full else 17, not full)


def request_video():
    click("Menu")
    click("Add Host video")
    click("Download video")


def test():
    check(not d.adb("shell", "pm", "path", PACKAGE, check=False).strip(), "Use a fresh emulator")
    # Keep the full storage form in view when the keyboard is dismissed.
    # Adjust only dp scaling on this disposable installer device. The pixel
    # dimensions and both separate performance workflows stay unchanged.
    pixels = d.adb("shell", "wm", "size").strip()
    d.adb("shell", "wm", "density", "180")
    time.sleep(3)
    density = d.adb("shell", "wm", "density").strip()
    check("Override density: 180" in density, "Installer test layout not applied")
    check(d.adb("shell", "wm", "size").strip() == pixels, "Display size changed")
    print("Installer viewport", pixels, "at 180 dpi", flush=True)
    d.isolate_network()
    d.prepare_capture()
    d.adb("shell", "svc", "power", "stayon", "true")
    d.adb("shell", "wm", "dismiss-keyguard")
    check("Success" in d.adb("install", root/"control/universal.apk", timeout=120), "Control installation failed")
    version(16, False)
    d.launch()
    click("Menu")
    click("Open local test lab")
    target(["Proof, on your device."])
    field = d.find({"profile-A"}, scroll=True)
    check(field.get("class") == "android.widget.EditText", "Wrong marker field")
    d.tap(field)
    time.sleep(1)
    d.adb("shell", "input", "keyevent", 123, *([67]*len("profile-A")))
    d.adb("shell", "input", "text", marker)
    time.sleep(3)
    d.seed_write(marker)
    d.marker(marker, "control-seeded")
    time.sleep(35)
    d.adb("shell", "input", "keyevent", 3)
    time.sleep(5)
    restore("control-restarted")
    install_app("core", 17)
    restore("core-offline")
    click("Menu")
    click("Add Host video")
    click("Cancel")
    check(not events, "Fetched before consent")
    check("POST_NOTIFICATIONS: granted=true" not in d.adb("shell", "dumpsys", "package", PACKAGE),
          "Unexpected Host permission before video offer")
    d.adb("shell", "appops", "set", PACKAGE, "REQUEST_INSTALL_PACKAGES", "allow")
    d.adb("reverse", "tcp:18443", "tcp:18443")
    click("Add Host video")
    for expected in [1, 3, 4]:
        click("Download video")
        target(["Transfer stopped · retry"])
        check(len(events) == expected, f"Unexpected requests in negative test {expected}: {events}")
        version(17, False)
    check(events[-1][1] == "bytes=262144-", "Transfer did not resume from exact offset")
    click("Download video")
    click("Cancel", system=True)
    check(len(events) == 5 and events[-1][1] is None, "Bad partial not discarded")
    version(17, False)
    d.adb("reverse", "--remove", "tcp:18443")
    restore("cancelled")
    request_video()
    click("Update", "Install", system=True)
    wait_installed(False)
    restore("with-split")
    click("Menu")
    target(["Video module installed"])
    check(len(events) == 5, "Unexpected additional transfer")
    check("POST_NOTIFICATIONS: granted=true" not in d.adb("shell", "dumpsys", "package", PACKAGE),
          "Installing video unexpectedly authorized the Host")
    print("Signed split confirmed from cache while offline, Host remains unauthorized", flush=True)
    # Replace just the installation with the same signed Core, retaining all data.
    install_app("core", 17)
    restore("core-again")
    d.adb("reverse", "tcp:18443", "tcp:18443")
    click("Menu")
    click("Add Host video")
    click("Install full app")
    click("Update", "Install", system=True)
    wait_installed(True)
    restore("full-fallback")
    click("Menu")
    target(["Video module installed"])
    check(len(events) == 7, "Unexpected fallback requests")
    print("PASS", json.dumps({"requests": events, "data": list(d.marker_observations)}))


out = root/"device"
out.mkdir()
marker = "lean-" + uuid.uuid4().hex[:16]
d = LabDevice(out)
server = ThreadingHTTPServer(("127.0.0.1", 18443), Origin)
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
tls.load_cert_chain(root/"keys/trial.crt", root/"keys/trial.key")
server.socket = tls.wrap_socket(server.socket, server_side=True)
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    test()
except Exception:
    print("Trial-only UI diagnostics", flush=True)
    try:
        print([(n.get("package"), d.text(n)[:80]) for n in d.tree().iter("node") if d.text(n) and d.visible(n)][:38])
    except Exception:
        pass
    diag = d.adb("logcat", "-d", "-s", "AndroidRuntime:E", "PackageInstaller:W", "LeanTrial:I")
    print([line for line in diag.splitlines() if "LeanTrial" in line and "at " not in line][-18:])
    print(diag[-2700:])
    print([line for line in d.adb("logcat", "-d", "-s", "PackageManager:W").splitlines() if PACKAGE in line][-8:])
    raise
finally:
    d.close()
    server.shutdown()
