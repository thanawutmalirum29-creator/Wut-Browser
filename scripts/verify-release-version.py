#!/usr/bin/env python3
"""Verify Android package, version, production signer, and the pinned published baseline."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path
from android_versions import BASELINE_CODE, BASELINE_SHA256, BASELINE_VERSION, CODE, VERSION


PACKAGE = "dev.wut.browser"
PRODUCTION_SIGNER = "ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71"


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def inspect_apk(path, build_tools):
    signature = subprocess.check_output(
        [str(build_tools / "apksigner"), "verify", "--verbose", "--print-certs", str(path)], text=True)
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: (\S+)$", signature, re.M)
    require(signers == [PRODUCTION_SIGNER], f"Unexpected production signer: {path.name}")
    badging = subprocess.check_output([str(build_tools / "aapt"), "dump", "badging", str(path)], text=True)
    package = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", badging, re.M)
    require(package is not None, f"Cannot read APK package/version: {path.name}")
    require("application-debuggable" not in badging, f"Debuggable APK cannot be released: {path.name}")
    name, code, version = package.groups()
    require(name == PACKAGE, f"Wrong APK package: {name}")
    return {"applicationId": name, "versionCode": int(code), "versionName": version,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "signerSha256": signers[0]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("metadata", type=Path)
    parser.add_argument("--apk", type=Path, required=True)
    parser.add_argument("--baseline-apk", type=Path, required=True)
    parser.add_argument("--build-tools", type=Path, required=True)
    args = parser.parse_args()
    require(args.version == VERSION, f"This release gate is scoped to reviewed v{VERSION}/code {CODE}")
    metadata = json.loads(args.metadata.read_text())
    elements = metadata.get("elements", [])
    require(len(elements) == 5 and sum(not e["filters"] for e in elements) == 1 and
            {f["value"] for e in elements for f in e["filters"] if f["filterType"] == "ABI"} ==
            {"arm64-v8a", "armeabi-v7a", "x86", "x86_64"}, "Missing universal or ABI APK")
    require(all(e["versionCode"] == CODE and e["versionName"] == VERSION for e in elements),
            "ABI version mismatch")
    require(metadata.get("applicationId") == PACKAGE, "Wrong metadata applicationId")
    require(elements[0].get("versionName") == args.version, "Tag and metadata versionName differ")
    require(elements[0].get("versionCode") == CODE, f"v{VERSION} must use versionCode {CODE}")
    baseline = inspect_apk(args.baseline_apk, args.build_tools)
    candidate = inspect_apk(args.apk, args.build_tools)
    require(baseline["sha256"] == BASELINE_SHA256, f"Published v{BASELINE_VERSION} APK bytes differ from the reviewed baseline")
    require((baseline["versionName"], baseline["versionCode"]) == (BASELINE_VERSION, BASELINE_CODE), "Unexpected baseline APK version")
    require((candidate["versionName"], candidate["versionCode"]) == (VERSION, CODE), "Unexpected candidate APK version")
    require(candidate["versionCode"] > baseline["versionCode"], "Release must upgrade the published APK")
    print(json.dumps({"status": "verified", "baseline": baseline, "candidate": candidate}, indent=2))


if __name__ == "__main__":
    main()
