#!/usr/bin/env python3
"""Verify v0.1.4 package, version, production signer, and the pinned published baseline."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path


PACKAGE = "dev.wut.browser"
BASELINE_SHA256 = "d8a4a294e116e2c5b54865db0e2dbe98ce8d9149ed746d51ad7cb4cf3372caae"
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
    require(args.version == "0.1.4", "This release gate is scoped to reviewed v0.1.4/code 5")
    metadata = json.loads(args.metadata.read_text())
    elements = metadata.get("elements", [])
    require(len(elements) == 1, "Expected one universal APK")
    require(metadata.get("applicationId") == PACKAGE, "Wrong metadata applicationId")
    require(elements[0].get("versionName") == args.version, "Tag and metadata versionName differ")
    require(elements[0].get("versionCode") == 5, "v0.1.4 must use versionCode 5")
    baseline = inspect_apk(args.baseline_apk, args.build_tools)
    candidate = inspect_apk(args.apk, args.build_tools)
    require(baseline["sha256"] == BASELINE_SHA256, "Published v0.1.3 APK bytes differ from the reviewed baseline")
    require((baseline["versionName"], baseline["versionCode"]) == ("0.1.3", 4), "Unexpected baseline APK version")
    require((candidate["versionName"], candidate["versionCode"]) == (args.version, 5), "Unexpected candidate APK version")
    require(candidate["versionCode"] > baseline["versionCode"], "Release must upgrade the published APK")
    print(json.dumps({"status": "verified", "baseline": baseline, "candidate": candidate}, indent=2))


if __name__ == "__main__":
    main()
