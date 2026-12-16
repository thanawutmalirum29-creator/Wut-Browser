"""Measure real APK bytes and reusable native WebRTC content without installing or changing APKs."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile


def inspect(path):
    with ZipFile(path) as apk:
        data = {}
        for entry in apk.infolist():
            if entry.filename.endswith("/libjingle_peerconnection_so.so"):
                data[entry.filename] = {
                    "storedBytes": entry.compress_size,
                    "sha256": hashlib.sha256(apk.read(entry)).hexdigest(),
                }
        return {"apkBytes": path.stat().st_size, "webrtc": data}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", nargs="+", type=Path)
    args = parser.parse_args()
    old = inspect(args.baseline)["webrtc"]
    for path in args.candidate:
        report = inspect(path)
        report["unchangedBytes"] = sum(
            item["storedBytes"] for name, item in report["webrtc"].items()
            if item["sha256"] == old.get(name, {}).get("sha256"))
        print(json.dumps({"file": path.name, **report}))
