"""Balanced installation order, one emulator, six samples per treatment at each target."""
import gzip
import json
import math
from pathlib import Path
import statistics
import subprocess
import sys
import time
import zipfile
from lean_pack import PACKAGE, NATIVE

root = Path(sys.argv[1]).resolve()
order = sys.argv[2]
assert order in ("ABBA", "BAAB")
variants = [{"A": "control", "B": "core"}[letter] for letter in order]
control = root/"control/universal.apk"
core = root/"core/universal.apk"
split = root/"video.apk"
split.write_bytes(gzip.decompress((root/"origin/video-17-x86_64.apk.gz").read_bytes()))
native = "lib/x86_64/"+NATIVE
with zipfile.ZipFile(control) as old, zipfile.ZipFile(split) as added:
    assert old.read(native) == added.read(native)


def adb(*args):
    return subprocess.check_output(["adb", *map(str, args)], text=True, timeout=120).strip()


def measure(variant):
    adb("shell", "am", "force-stop", PACKAGE)
    result = adb("install", "-r", control) if variant == "control" else adb("install-multiple", "-r", core, split)
    assert "Success" in result
    paths = adb("shell", "pm", "path", PACKAGE)
    assert ("split_config.wutvideo.apk" in paths) == (variant == "core")
    adb("logcat", "-c")
    launch = adb("shell", "am", "start", "-W", "-n", PACKAGE+"/dev.wut.browser.MainActivity",
                 "--ez", "ownedBenchmark", "true")
    assert "Status: ok" in launch, launch
    for _ in range(140):
        time.sleep(1)
        log = adb("logcat", "-d", "-v", "raw", "-s", "WutTabVideo:I", "AndroidRuntime:E")
        if "MEASURED" in log or "FAILED" in log or "FATAL EXCEPTION" in log:
            break
        if not subprocess.run(["adb","shell","pidof",PACKAGE],capture_output=True).stdout:
            break
    print(variant, log[-3200:], flush=True)
    if "MEASURED" not in log:
        crash = adb("logcat", "-d", "-b", "crash", "-v", "brief")
        print(crash[:3200], flush=True)
        print(adb("shell", "dumpsys", "activity", "exit-info", PACKAGE)[:1200])
    assert "MEASURED" in log
    samples = [json.loads(line.split("SAMPLE ")[1]) for line in log.splitlines() if "SAMPLE {" in line]
    assert [s["target"] for s in samples] == [15, 30]
    for s in samples:
        assert s["width"] == 640 and s["height"] == 360 and s["decoded"] > 0 and s["bytes"] > 0
        s["variant"] = variant
        s["displayedFps"] = 1000*s["frames"]/s["elapsedMs"]
        s["chartPsnrDb"] = 10*math.log10(255**2/max(1.e-9, s["chartMse"]))
        s["qpPerFrame"] = s["qp"]/s["decoded"]
    return samples


assert adb("get-serialno").startswith("emulator-") and adb("shell", "getprop", "ro.kernel.qemu") == "1"
assert not subprocess.run(["adb","shell","pm","path",PACKAGE],capture_output=True).stdout
adb("shell", "wm", "dismiss-keyguard")
print(adb("shell", "getprop", "ro.build.fingerprint"))
print(adb("shell", "dumpsys", "webviewupdate").splitlines()[:4])
# Finish first-boot WebView provisioning before alternating installs.
adb("install", "-r", control)
adb("shell", "am", "start", "-W", "-n", PACKAGE+"/dev.wut.browser.MainActivity")
time.sleep(25)
adb("shell", "am", "force-stop", PACKAGE)
rows = []
out = root/"samples.json"
# Balance order across two independent runs. Compare all measured samples.
for index, name in enumerate(variants * 3):
    print("Sample", index+1, name, flush=True)
    rows.extend(measure(name))
    out.write_text(json.dumps(rows, indent=2))
for rate in [15, 30]:
    for name in ["control", "core"]:
        selected = [s for s in rows if s["variant"] == name and s["target"] == rate]
        print("Median", name, rate, {k:round(statistics.median(s[k] for s in selected), 3)
              for k in ["displayedFps","chartPsnrDb","qpPerFrame","width","height","dropped"]})
