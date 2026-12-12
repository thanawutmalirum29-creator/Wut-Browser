#!/usr/bin/env python3
"""Check that fixture trust is opt-in, and private server keys stay out of the app APK."""
import argparse
import json
from pathlib import Path
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("app_apk", type=Path)
parser.add_argument("--expect-fixtures", choices=("yes", "no"), required=True)
parser.add_argument("--test-apk", type=Path)
args = parser.parse_args()
with zipfile.ZipFile(args.app_apk) as archive:
    names = set(archive.namelist())
    ca = "res/raw/wut_network_fixture_ca.pem" in names
    config = "res/xml/wut_network_fixture_security.xml" in names
    private_files = sorted(name for name in names if "network-fixtures/" in name or name.endswith("-key.der"))
    assert not private_files, f"Private fixture material must never enter the application APK: {private_files}"
    assert ca == config == (args.expect_fixtures == "yes"), {"ca": ca, "config": config, "expected": args.expect_fixtures}
result = {"appApk": args.app_apk.name, "fixtureCaPresent": ca, "fixtureConfigPresent": config,
          "privateFixtureKeysInApp": False, "scope": "ZIP packaging inspection, not a substitute for runtime TLS tests"}
if args.test_apk:
    with zipfile.ZipFile(args.test_apk) as archive:
        assets = set(archive.namelist())
        keys = all(f"assets/network-fixtures/{label}-key.der" in assets for label in ("trusted", "untrusted"))
        assert keys == (args.expect_fixtures == "yes"), "Test fixture key packaging does not match opted-in build"
        result["serverKeysInAndroidTestOnly"] = keys
print(json.dumps(result, indent=2))
