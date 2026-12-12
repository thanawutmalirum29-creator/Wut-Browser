#!/usr/bin/env python3
"""Convert AndroidJUnitRunner raw status records into JUnit XML and a truthful summary.

adb's exit code alone does not indicate whether JUnit assertions passed. Status -3/-4 are
skips/assumption failures; they are never counted as passes. Missing runner completion,
an incomplete test or a reported failure fails this parser even if adb returned zero.
"""
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

source = Path(sys.argv[1])
xml_path = Path(sys.argv[2])
text = source.read_text(errors="replace")
buffer = {}
last_key = None
started = set()
cases = []
for line in text.splitlines():
    if line.startswith("INSTRUMENTATION_STATUS: "):
        value = line.removeprefix("INSTRUMENTATION_STATUS: ")
        if "=" in value:
            last_key, content = value.split("=", 1)
            buffer[last_key] = content
    elif line.startswith("INSTRUMENTATION_STATUS_CODE: "):
        code = int(line.split(":", 1)[1].strip())
        identity = (buffer.get("class", "unknown"), buffer.get("test", "unknown"))
        if code == 1:
            started.add(identity)
        elif code in (0, -1, -2, -3, -4):
            started.discard(identity)
            cases.append((identity, code, buffer.get("stack") or buffer.get("stream", "")))
        buffer = {}
        last_key = None
    elif last_key and not line.startswith("INSTRUMENTATION_"):
        buffer[last_key] = buffer.get(last_key, "") + "\n" + line

runner_ok = "INSTRUMENTATION_CODE: -1" in text and "INSTRUMENTATION_FAILED" not in text
failures = sum(code in (-1, -2) for _, code, _ in cases)
skipped = sum(code in (-3, -4) for _, code, _ in cases)
suite = ET.Element("testsuite", name="AndroidJUnitRunner", tests=str(len(cases)),
                   failures=str(failures), skipped=str(skipped), errors="0")
for (class_name, test_name), code, detail in cases:
    case = ET.SubElement(suite, "testcase", classname=class_name, name=test_name)
    if code in (-3, -4):
        ET.SubElement(case, "skipped", message=detail.splitlines()[0] if detail else "Feature or phase unavailable").text = detail
    elif code in (-1, -2):
        ET.SubElement(case, "failure", message=detail.splitlines()[0] if detail else "Android test failed").text = detail
if not runner_ok or not cases or started:
    case = ET.SubElement(suite, "testcase", classname="runner", name="completion")
    ET.SubElement(case, "error", message="Missing runner completion or incomplete tests").text = str(sorted(started))
    suite.set("errors", "1")
    suite.set("tests", str(len(cases) + 1))
xml_path.parent.mkdir(parents=True, exist_ok=True)
ET.ElementTree(suite).write(xml_path, encoding="utf-8", xml_declaration=True)
summary = {"tests": len(cases), "passed": len(cases) - failures - skipped, "failed": failures,
           "skipped": skipped, "runnerCompleted": runner_ok, "incompleteTests": len(started)}
xml_path.with_suffix(".json").write_text(json.dumps(summary, indent=2) + "\n")
print(json.dumps(summary))
raise SystemExit(0 if runner_ok and cases and not started and failures == 0 else 1)
