#!/usr/bin/env python3
"""Refuse to publish a tag whose semantic version differs from the APK metadata."""
import json
import sys
from pathlib import Path

expected, metadata_path = sys.argv[1:]
metadata = json.loads(Path(metadata_path).read_text())
elements = metadata.get("elements", [])
assert len(elements) == 1, "Expected one universal APK"
assert metadata.get("applicationId") == "dev.wut.browser", "Wrong applicationId"
assert elements[0].get("versionName") == expected, "Tag and APK versionName differ"
assert int(elements[0].get("versionCode", 0)) > 0, "Missing versionCode"
print(json.dumps({"applicationId": metadata["applicationId"], "versionName": expected,
                  "versionCode": elements[0]["versionCode"], "status": "verified"}))
