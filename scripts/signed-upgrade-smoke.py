#!/usr/bin/env python3
"""Exercise published-to-candidate production install-r using only the bundled fixture UI.

Requires a fresh disposable emulator. No test APK, run-as, WebView debugging, JavaScript
injection, app-data clearing, or TLS exceptions are used. Every missing UI/state check fails.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import time
import uuid
import zipfile
from pathlib import Path
from android_versions import BASELINE_CODE, CODE
from xml.etree import ElementTree as ET


PACKAGE = "dev.wut.browser"
COMPONENT = f"{PACKAGE}/.MainActivity"
FIXTURE = "https://appassets.androidplatform.net/test/index.html"
FIXTURE_HOST = "appassets.androidplatform.net"
FIXTURE_TITLE = "Wut Browser · Local test lab"
STORAGE_KEYS = ("local", "cookie", "indexed", "cache")

# The platform `uiautomator dump` insists on one second with no accessibility events,
# then returns normally without writing on timeout. The bundled fixture updates every
# 250 ms. Use the same shell bridge with a bounded idle attempt and a fresh live root.
# This helper is a shell-owned DEX file, not an APK or target-app instrumentation.
DUMP_HELPER_SOURCE = r'''
import android.app.UiAutomation;
import android.graphics.Rect;
import android.os.SystemClock;
import android.util.Xml;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.TimeoutException;
import org.xmlpull.v1.XmlSerializer;

public final class WutUiDump {
    private static int count;

    private static String value(CharSequence text) {
        return text == null ? "" : text.toString();
    }

    private static void writeNode(XmlSerializer xml, AccessibilityNodeInfo node,
            Rect viewport, int depth) throws Exception {
        if (++count > 10000 || depth > 100) throw new IllegalStateException("Hierarchy limit exceeded");
        Rect bounds = new Rect();
        node.getBoundsInScreen(bounds);
        if (!node.isVisibleToUser() || !bounds.intersect(viewport)) bounds.setEmpty();
        xml.startTag(null, "node");
        xml.attribute(null, "text", value(node.getText()));
        xml.attribute(null, "content-desc", value(node.getContentDescription()));
        xml.attribute(null, "class", value(node.getClassName()));
        xml.attribute(null, "package", value(node.getPackageName()));
        xml.attribute(null, "resource-id", value(node.getViewIdResourceName()));
        xml.attribute(null, "bounds", bounds.toShortString());
        xml.attribute(null, "clickable", Boolean.toString(node.isClickable()));
        xml.attribute(null, "enabled", Boolean.toString(node.isEnabled()));
        xml.attribute(null, "scrollable", Boolean.toString(node.isScrollable()));
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                try { writeNode(xml, child, viewport, depth + 1); }
                finally { child.recycle(); }
            }
        }
        xml.endTag(null, "node");
    }

    public static void main(String[] args) {
        try { capture(args); }
        catch (Throwable failure) {
            // app_process otherwise delegates an uncaught exception to RuntimeInit,
            // which kills this process and hides the Java cause behind shell exit 137.
            failure.printStackTrace(System.err);
            System.err.flush();
            System.exit(2);
        }
    }

    private static void capture(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("Expected output path and capture token");
        File output = new File(args[0]);
        if (output.exists()) throw new IllegalStateException("Capture path must be fresh");
        Class<?> type = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
        Object wrapper = type.getConstructor().newInstance();
        type.getMethod("connect").invoke(wrapper);
        try {
            UiAutomation ui = (UiAutomation) type.getMethod("getUiAutomation").invoke(wrapper);
            try { ui.waitForIdle(100, 1000); }
            catch (TimeoutException busy) { /* Capture the live tree even while counters update. */ }
            // Activity launch can finish before its first accessible window exists.
            // Poll the actual root/bounds condition; do not treat an empty tree as evidence.
            AccessibilityNodeInfo root = null;
            Rect viewport = new Rect();
            long deadline = SystemClock.uptimeMillis() + 5000;
            while (SystemClock.uptimeMillis() < deadline) {
                root = ui.getRootInActiveWindow();
                if (root != null) {
                    root.getBoundsInScreen(viewport);
                    if (root.isVisibleToUser() && !viewport.isEmpty()) break;
                    root.recycle();
                    root = null;
                }
                SystemClock.sleep(100);
            }
            if (root == null) throw new IllegalStateException("No visible active accessibility root within 5000 ms");
            try (FileOutputStream stream = new FileOutputStream(output)) {
                XmlSerializer xml = Xml.newSerializer();
                xml.setOutput(stream, "UTF-8");
                xml.startDocument("UTF-8", true);
                xml.startTag(null, "hierarchy");
                xml.attribute(null, "capture-token", args[1]);
                xml.attribute(null, "captured-elapsed-ms", Long.toString(SystemClock.elapsedRealtime()));
                writeNode(xml, root, viewport, 0);
                xml.endTag(null, "hierarchy");
                xml.endDocument();
                xml.flush();
                stream.getFD().sync();
            } finally { root.recycle(); }
            System.out.println("WUT_UI_DUMP " + args[1]);
        } finally { type.getMethod("disconnect").invoke(wrapper); }
    }
}
'''


def build_dump_helper(directory):
    sdk = Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or "")
    android_jar = sdk / "platforms/android-36/android.jar"
    d8 = sdk / "build-tools/36.0.0/d8"
    require(android_jar.is_file() and d8.is_file(), "API36 platform and Build Tools36 are required for the shell UI helper")
    java_home = os.environ.get("JAVA_HOME")
    javac = str(Path(java_home) / "bin/javac") if java_home else shutil.which("javac")
    require(javac, "JDK javac is required for the shell UI helper")
    directory.mkdir(parents=True, exist_ok=False)
    source = directory / "WutUiDump.java"
    source.write_text(DUMP_HELPER_SOURCE)
    classes = directory / "classes"
    dex = directory / "dex"
    classes.mkdir()
    dex.mkdir()
    subprocess.run([javac, "--release", "8", "-classpath", str(android_jar), "-d", str(classes), str(source)],
                   check=True, capture_output=True, text=True, timeout=45)
    subprocess.run([str(d8), "--min-api", "26", "--lib", str(android_jar), "--output", str(dex),
                    str(classes / "WutUiDump.class")], check=True, capture_output=True, text=True, timeout=45)
    archive = directory / "wut-ui-dump.jar"
    with zipfile.ZipFile(archive, "w") as jar:
        jar.write(dex / "classes.dex", "classes.dex")
    return archive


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
        self.helper_path = None
        self.helper_evidence = {}
        self.capture_count = 0
        self.marker_observations = {}

    def adb(self, *args, check=True, timeout=45):
        result = subprocess.run(["adb", "-s", self.serial, *map(str, args)], capture_output=True,
                                text=True, check=False, timeout=timeout)
        if check and result.returncode:
            detail = (result.stderr + "\n" + result.stdout).strip()[-4000:]
            raise RuntimeError(f"adb command failed ({result.returncode}): {detail}")
        return result.stdout

    def prepare_capture(self):
        archive = build_dump_helper(self.output / "ui-helper")
        self.helper_path = "/data/local/tmp/wut-ui-dump-" + uuid.uuid4().hex + ".jar"
        self.adb("push", archive, self.helper_path)
        self.helper_evidence = {
            "method": "shell_owned_accessibility_helper", "targetInstrumentation": False,
            "targetDebugging": False, "appPrivateDataRead": False,
            "helperSha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
            "idleQuietMillis": 100, "idleTimeoutMillis": 1000,
            "visibleRootTimeoutMillis": 5000, "visibleRootPollMillis": 100,
            "captureProcessTimeoutSeconds": 15, "freshCaptureTokenRequired": True,
        }

    def tree(self):
        require(self.helper_path, "Shell accessibility helper is not prepared")
        token = uuid.uuid4().hex
        path = "/sdcard/wut-signed-upgrade-" + token + ".xml"
        self.last_xml = ""
        try:
            output = self.adb("shell", "env", "CLASSPATH=" + self.helper_path + ":/system/framework/uiautomator.jar",
                              "app_process", "/system/bin", "WutUiDump", path, token, timeout=15)
            require("WUT_UI_DUMP " + token in output.splitlines(), "Fresh hierarchy capture did not report success")
            xml = self.adb("exec-out", "cat", path, timeout=5)
            tree = ET.fromstring(xml)
            require(tree.tag == "hierarchy" and tree.get("capture-token") == token,
                    "Hierarchy capture token is missing or stale")
            require(tree.find("node") is not None, "Fresh hierarchy has no active root")
            require(int(tree.get("captured-elapsed-ms", "0")) > 0, "Hierarchy capture time is missing")
            self.last_xml = xml
            self.capture_count += 1
            return tree
        except Exception as error:
            # Preserve the first failing attempt even when a later failure screenshot
            # can read the now-ready window. A retry/screenshot never counts as a pass.
            (self.output / f"ui-capture-error-{token}.txt").write_text(f"{type(error).__name__}: {error}\n")
            try:
                (self.output / f"ui-capture-logcat-{token}.txt").write_text(
                    self.adb("logcat", "-d", "-v", "threadtime", check=False, timeout=10))
            except Exception as logging_error:
                (self.output / f"ui-capture-log-error-{token}.txt").write_text(str(logging_error))
            raise
        finally:
            self.adb("shell", "rm", "-f", path, check=False, timeout=5)

    def snapshot(self, name, *, refresh=True):
        if refresh:
            self.tree()
        require(self.last_xml, "No fresh hierarchy is available for evidence")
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

    @staticmethod
    def native_nodes(tree):
        web = {child for view in tree.iter("node") if view.get("class") == "android.webkit.WebView"
               for child in view.iter("node")}
        return [node for node in tree.iter("node") if node not in web and node.get("package") == PACKAGE
                and Device.visible(node)]

    def native_control(self, labels, *, panel=None):
        deadline = time.monotonic() + 35
        swipes = 0
        while time.monotonic() < deadline:
            nodes = self.native_nodes(self.tree())
            hits = [node for node in nodes if self.text(node) in labels and node.get("enabled") == "true"]
            require(len(hits) <= 1, "Ambiguous native control")
            if hits:
                return hits[0]
            # Scroll only the app's menu, never a page behind it.
            scroll = [node for node in nodes if node.get("scrollable") == "true"]
            if panel and swipes < 3 and len(scroll) == 1 and any(self.text(n) in panel for n in nodes):
                left, top, right, bottom = self.bounds(scroll[0])
                self.adb("shell", "input", "swipe", (left + right) // 2, top + (bottom-top)*3//4,
                         (left + right) // 2, top + (bottom-top)//4, 350)
                swipes += 1
            time.sleep(.3)
        raise RuntimeError(f"Missing native control: {sorted(labels)}")

    def verify_address(self, phase):
        # The compact toolbar displays an origin until the user opens the editor.
        # Read the complete URL once per launch without submitting it or navigating.
        self.verified_address = None
        self.tap(self.native_control({FIXTURE_HOST}))
        field = self.native_control({FIXTURE})
        require(field.get("class") == "android.widget.EditText", "Expected the editable URL in the toolbar")
        self.snapshot(phase + "-address", refresh=False)
        self.verified_address = self.text(field)
        self.adb("shell", "input", "keyevent", "KEYCODE_BACK")
        self.native_control({FIXTURE_HOST})

    def fixture_view(self, tree):
        # The live address bar must identify the selected page. A matching string in
        # some other window or an off-screen tab is not evidence of the owned page.
        selected = [node for node in self.native_nodes(tree)
                    if (node.get("class") == "android.widget.EditText" and self.text(node) == FIXTURE)
                    or (self.text(node) == FIXTURE_HOST and getattr(self, "verified_address", None) == FIXTURE)]
        require(len(selected) == 1, "The selected address bar does not show the owned local fixture")
        views = [node for node in tree.iter("node") if node.get("package") == PACKAGE
                 and node.get("class") == "android.webkit.WebView" and self.visible(node)
                 and any(self.text(child) == "Read marker" for child in node.iter("node"))]
        require(views, "The owned fixture's live WebView is unavailable")
        return views[-1]  # Prefer the document node over its enclosing native WebView.

    @staticmethod
    def visible(node):
        left, top, right, bottom = Device.bounds(node)
        return right > left and bottom > top

    @staticmethod
    def saved_fixture_tab(tree):
        nodes = [node for node in tree.iter("node") if Device.visible(node)]
        require(not any(node.get("class") == "android.webkit.WebView" for node in nodes),
                "A website opened automatically on cold launch")
        tabs = [node for node in nodes if node.get("package") == PACKAGE and Device.text(node) == FIXTURE_TITLE]
        require(len(tabs) == 1, "Expected exactly one saved local test tab")
        return tabs[0]

    def select_saved_fixture(self, phase):
        # Both signed releases restore tab metadata first. Never reopen the
        # lab via the menu or write a new marker after the original seed.
        self.find({FIXTURE_TITLE})
        tab = self.saved_fixture_tab(ET.fromstring(self.last_xml))
        self.snapshot(phase, refresh=False)
        self.tap(tab)

    def storage_response(self, view):
        def unique_object(pairs):
            value = {}
            for key, item in pairs:
                require(key not in value, "Duplicate storage response key")
                value[key] = item
            return value

        responses = []
        for node in view.iter("node"):
            if not self.visible(node):
                continue
            try:
                value = json.loads(self.text(node), object_pairs_hook=unique_object)
            except (ValueError, RuntimeError):
                continue
            if isinstance(value, dict) and set(value) == set(STORAGE_KEYS):
                require(all(item is None or isinstance(item, str) for item in value.values()),
                        "Storage response has unexpected value types")
                responses.append(value)
        # Never assemble a pass by merging separate key/value fragments or windows.
        unique = {json.dumps(value, sort_keys=True) for value in responses}
        require(len(unique) <= 1, "Conflicting complete storage responses are displayed")
        return responses[0] if responses else None

    def find(self, labels, *, scroll=False, timeout=35):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            tree = self.tree()
            scope = self.fixture_view(tree) if scroll else tree
            for node in scope.iter("node"):
                left, top, right, bottom = self.bounds(node)
                if node.get("package") == PACKAGE and self.text(node) in labels and right > left and bottom > top:
                    return node
            if scroll:
                # Scrolling is restricted to the owned fixture, never the initially loaded game.
                left, top, right, bottom = self.bounds(scope)
                self.adb("shell", "input", "swipe", (left + right) // 2,
                         top + (bottom - top) * 3 // 4, (left + right) // 2,
                         top + (bottom - top) // 3, 350)
            time.sleep(0.5)
        raise RuntimeError(f"Required visible UI target did not appear: {sorted(labels)}")

    def uncovered_marker(self, marker, deadline):
        # 0.1.6 uses an in-app Compose keyboard. Android Back can leave it
        # covering both Write and the address bar even though WebView reports
        # visible button bounds. Never send a blind Back or tap through it.
        def controls(tree, label):
            web_nodes = {child for view in tree.iter("node")
                         if view.get("class") == "android.webkit.WebView"
                         for child in view.iter("node")}
            return [node for node in tree.iter("node") if node not in web_nodes
                    and node.get("package") == PACKAGE and node.get("content-desc") == label
                    and node.get("enabled") == "true" and self.visible(node)]

        # A swipe on the live document ends by querying the current editor
        # again, even when it only scrolls. Use fresh controls after each
        # swipe. Never assume that Hide remains effective for the next one.
        hides = 0
        while time.monotonic() < deadline:
            tree = self.tree()
            hide = controls(tree, "Hide")
            system = controls(tree, "System keyboard")
            if hides < 3 and len(hide) == len(system) == 1:
                self.tap(hide[0])
                hides += 1
            elif not hide and not system:
                try:
                    view = self.fixture_view(tree)
                except RuntimeError:
                    time.sleep(0.25)
                    continue
                fields = [node for node in view.iter("node")
                          if node.get("class") == "android.widget.EditText"
                          and self.text(node) == marker and self.visible(node)]
                if len(fields) == 1:
                    return view
            time.sleep(0.25)
        raise RuntimeError("Expected the uncovered local fixture and the typed marker before Write")

    def launch(self):
        self.adb("shell", "am", "start", "-W", "-n", COMPONENT)

    def isolate_network(self):
        # These are normal settings on this disposable emulator, not app routing
        # changes. Commands are asynchronous: require the observed default route to
        # disappear before the baseline's normal first-launch website can open.
        (self.output / "network-before.txt").write_text(self.adb("shell", "dumpsys", "connectivity"))
        self.adb("shell", "cmd", "connectivity", "airplane-mode", "enable")
        self.adb("shell", "svc", "wifi", "disable")
        self.adb("shell", "svc", "data", "disable")
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            state = self.adb("shell", "dumpsys", "connectivity")
            (self.output / "network-offline.txt").write_text(state)
            if re.search(r"^\s*Active default network:\s*none\s*$", state, re.M):
                return
            time.sleep(0.2)
        raise RuntimeError("The disposable emulator still has a default network; refusing first app launch")

    def fixture_top(self):
        deadline = time.monotonic() + 35
        while time.monotonic() < deadline:
            tree = self.tree()
            try:
                webview = self.fixture_view(tree)
            except RuntimeError:
                time.sleep(0.5)
                continue
            if webview is not None:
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

    def seed_write(self, expected):
        # The original 0.1.8 release saw the correct typed marker but all
        # four storage values were null after Read. Do not race an async
        # Write with Read or count a tap as proof of persistence.
        label = "Write local storage, cookie, IndexedDB, cache"
        deadline = time.monotonic() + 35
        while time.monotonic() < deadline:
            view = self.uncovered_marker(expected, deadline)
            left, top, right, bottom = self.bounds(view)
            buttons = [n for n in view.iter("node") if self.text(n) == label
                       and n.get("class") == "android.widget.Button"
                       and n.get("enabled") == "true" and n.get("clickable") == "true"]
            if len(buttons) == 1:
                x1, y1, x2, y2 = self.bounds(buttons[0])
                if left <= x1 < x2 <= right and top + 48 <= y1 < y2 <= bottom - 48:
                    require(any(self.text(n) == "Not read yet." for n in view.iter("node")),
                            "Fresh fixture must be unread before the only seed write")
                    self.snapshot("before-seed-write", refresh=False)
                    self.tap(buttons[0])
                    break
            # Keep the target away from clipped viewport edges. Scroll only
            # the owned document; no game interaction or JS injection.
            self.adb("shell", "input", "swipe", (left + right) // 2,
                     top + (bottom - top) * 3 // 4, (left + right) // 2,
                     top + (bottom - top) // 2, 250)
            time.sleep(0.5)
        else:
            raise RuntimeError("No fully visible fixture Write button with the typed marker")
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            tree = self.tree()
            view = self.fixture_view(tree)
            values = self.storage_response(view)
            if values == dict.fromkeys(STORAGE_KEYS, expected):
                self.snapshot("seed-write-completed", refresh=False)
                return values
            if values is not None:
                require(False, f"Seed Write returned mismatching storage: {values!r}")
            # Reveal the response, but do not tap Write or Read again.
            left, top, right, bottom = self.bounds(view)
            self.adb("shell", "input", "swipe", (left + right) // 2,
                     top + (bottom - top) * 3 // 4, (left + right) // 2,
                     top + (bottom - top) // 2, 250)
            time.sleep(0.5)
        raise RuntimeError("Seed Write did not return all four storage markers before Read")

    def marker(self, expected, phase, *, require_unread=False):
        # Restored scroll position may put Read marker above the viewport. Start from the
        # same owned page's top; never create a replacement tab to mask metadata loss.
        self.fixture_top()
        read_button = self.find({"Read marker"}, scroll=True)
        before = ET.fromstring(self.last_xml)
        before_view = self.fixture_view(before)
        unread = any(self.text(node) == "Not read yet." for node in before_view.iter("node"))
        if require_unread:
            require(unread, "Fresh restored document must show 'Not read yet.' before the storage read")
        self.tap(read_button)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            tree = self.tree()
            view = self.fixture_view(tree)
            values = self.storage_response(view)
            if values is not None and all(values.get(key) == expected for key in STORAGE_KEYS):
                # Save the exact freshly parsed hierarchy, not a second unrelated dump.
                self.snapshot(phase, refresh=False)
                self.marker_observations[phase] = {
                    "captureToken": tree.get("capture-token"),
                    "capturedElapsedMillis": int(tree.get("captured-elapsed-ms")),
                    "selectedAddress": FIXTURE, "freshUnreadRequired": require_unread,
                    "unreadBeforeRead": unread, "readButtonTapped": True,
                    "completeFourKeyResponse": True, "visibleResponse": True,
                }
                return {key: values[key] for key in STORAGE_KEYS}
            # The rendered JSON may be just below the controls on a small display.
            if values is None:
                left, top, right, bottom = self.bounds(view)
                self.adb("shell", "input", "swipe", (left + right) // 2,
                         top + (bottom - top) * 3 // 4, (left + right) // 2,
                         top + (bottom - top) // 2, 250)
            time.sleep(0.5)
        raise RuntimeError(f"Four persisted storage markers were not visible/matching in {phase}")

    def close(self):
        if self.helper_path:
            self.adb("shell", "rm", "-f", self.helper_path, check=False)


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
              "beforeVersionCode": BASELINE_CODE, "afterVersionCode": CODE, "marker": marker,
              "scope": "Production signed APKs, bundled local fixture, actual adb install-r; no login or gameplay",
              "seedSettleSeconds": 35, "backgroundSettleSeconds": 5,
              "startedEpochMs": int(time.time() * 1000)}
    device = None
    try:
        device = Device(args.output)
        require(not device.adb("shell", "pm", "path", PACKAGE, check=False).strip(),
                "Emulator must be fresh; refusing to remove any existing Wut installation")
        # The local fixture needs no network. Keep the default first-launch game request offline.
        device.isolate_network()
        result["noDefaultNetworkBeforeFirstLaunch"] = True
        device.prepare_capture()
        result["androidApi"] = int(device.adb("shell", "getprop", "ro.build.version.sdk").strip())
        result["physicalDevice"] = False
        (args.output / "device.txt").write_text(device.adb("shell", "getprop", "ro.build.fingerprint"))
        (args.output / "webview-provider.txt").write_text(device.adb("shell", "dumpsys", "webviewupdate"))
        installed = device.adb("install", str(args.baseline.resolve()), timeout=90)
        require("Success" in installed, "Published production baseline installation failed")
        (args.output / "baseline-package.txt").write_text(device.version(BASELINE_CODE))
        device.launch()
        device.tap(device.native_control({"Quick actions, drag to move", "คำสั่งด่วน ลากเพื่อย้าย"}))
        device.tap(device.native_control({"Menu", "เมนู"}, panel={"Quick actions", "คำสั่งด่วน"}))
        device.tap(device.native_control({"Open local test lab", "เปิดเว็บทดสอบในเครื่อง"}, panel={"WUT BROWSER"}))
        device.find({"Proof, on your device."})
        device.verify_address("baseline-seed")
        field = device.find({"profile-A"}, scroll=True)
        require(field.get("class") == "android.widget.EditText", "Fixture marker input is not editable")
        device.tap(field)
        device.adb("shell", "input", "keyevent", 123, *([67] * 80))
        device.adb("shell", "input", "text", marker)
        result["seedWriteStorage"] = device.seed_write(marker)
        result["seedStorage"] = device.marker(marker, "baseline-seeded")
        # This deliberately documents a normal persistence grace period; it is not a power-loss guarantee.
        for _ in range(35):
            time.sleep(1)
        device.adb("shell", "input", "keyevent", 3)
        time.sleep(5)
        device.adb("shell", "am", "force-stop", PACKAGE)
        device.launch()
        device.select_saved_fixture("baseline-blank")
        device.verify_address("baseline-restarted")
        result["baselineBlankBeforeSelection"] = True
        result["baselineRestartStorage"] = device.marker(marker, "baseline-restarted", require_unread=True)
        device.adb("shell", "input", "keyevent", 3)
        time.sleep(5)
        installed = device.adb("install", "-r", str(args.candidate.resolve()), timeout=90)
        (args.output / "install-r.txt").write_text(installed)
        require("Success" in installed, "Production signed in-place update failed")
        (args.output / "candidate-package.txt").write_text(device.version(CODE))
        device.launch()
        device.select_saved_fixture("candidate-blank")
        device.verify_address("candidate-restored")
        result["blankBeforeSelection"] = True
        result["upgradedStorage"] = device.marker(marker, "candidate-restored", require_unread=True)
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
        if device is not None:
            result["uiCapture"] = dict(device.helper_evidence, successfulFreshCaptures=device.capture_count)
            result["markerObservations"] = device.marker_observations
            try:
                device.close()
            except Exception as cleanup_error:
                result["helperCleanupError"] = str(cleanup_error)
        result["finishedEpochMs"] = int(time.time() * 1000)
        (args.output / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
