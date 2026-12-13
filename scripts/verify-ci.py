#!/usr/bin/env python3
"""Revalidate CI artifacts without release permissions, including PR merge commits."""
import copy
import importlib.util
import json
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET

from cloud_evidence import hashes, require, validate_cloud, validate_report
from desktop_evidence import validate_cloud_host
from gaming_evidence import context as gaming_context

spec = importlib.util.spec_from_file_location("gate", "scripts/verify-release-evidence.py")
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


def root(name, marker):
    found = list((Path("reports") / f"{name}-{os.environ['GITHUB_RUN_ATTEMPT']}").rglob(marker))
    require(len(found) == 1, f"Missing or ambiguous {marker}")
    return found[0].parent


def compare_shards(source, canonical):
    # The four isolated devices use fresh, independently signed debug builds.
    # Never feed these paths into the canonical release evidence verifier.
    roots = {lane: root("shadow-" + lane, "device-run.json") for lane in gate.SHARDS}
    devices = {lane: gate.validate_device(directory, source, lane) for lane, directory in roots.items()}
    reference = gate.validate_device(canonical, source, "canonical")
    for lane, device in devices.items():
        require(device["systemImageMetadataSha256"] == reference["systemImageMetadataSha256"],
                f"Different SDK image for {lane}")
        if lane != "profile-upgrade":
            gate.candidate_hashes(roots[lane])
    full = roots["full-suite"]
    ordinary, actual, _ = gate.validate_full(full, Path.cwd())
    require(actual == gate.cases(canonical / "android-tests.xml"), "Shadow and canonical test inventory/results differ")
    gate.validate_gaming(full, actual, lane="full-suite")
    gate.validate_adaptive(full, actual, lane="full-suite")
    gate.validate_profiles(full, actual, source, Path.cwd(), upgrade_root=roots["profile-upgrade"])
    migration = roots["published-source-migration"]
    gate.validate_migration(migration, source, gate.candidate_hashes(migration))
    gate.validate_same_source(roots["same-source-upgrade"])
    return {"fullSuite": ordinary, "devices": devices, "canonicalDevice": reference,
            "releaseEvidence": False}


def negative_controls(full, sha):
    """Reject damaged copies of actual artifacts, leaving the originals in place."""
    rejected = []

    def reject(label, check):
        try:
            check()
        except SystemExit:
            rejected.append(label)
        else:
            raise SystemExit(f"Gate accepted invalid evidence: {label}")

    designated = {"event": "push", "head_branch": "main",
                  "head_commit": {"message": "[publish-stable-v0.1.7] Release Wut Browser"}}
    require(not gate.require_endurance("stable", designated), "Wrong stable workload selection")
    require(gate.require_endurance("preview", designated), "Preview still requires endurance")
    reject("unmarked-stable", lambda: gate.require_endurance("stable", dict(designated, head_commit={})))
    reject("pr-as-stable", lambda: gate.require_endurance("stable", dict(designated, event="pull_request")))
    reject("branch-as-main", lambda: gate.require_endurance("stable", dict(designated, head_branch="feature")))
    reject("stale-device-source", lambda: gate.validate_device(full, "wrong-source", "canonical"))
    reject("canonical-as-shadow", lambda: gaming_context(full, "full-suite"))
    with TemporaryDirectory() as temporary:
        work = Path(temporary)
        reject("missing-artifact", lambda: gate.candidate_hashes(work))
        shutil.copyfile(full / "device-test-evidence.json", work / "device-test-evidence.json")
        device = gate.read_json(full / "device-run.json")
        device["sequence"] = [gate.SHARDS["full-suite"]]
        (work / "device-run.json").write_text(json.dumps(device))
        reject("incomplete-canonical-sequence", lambda: gaming_context(work, "canonical"))
        device["lane"] = "full-suite"
        (work / "device-run.json").write_text(json.dumps(device))
        reject("shadow-as-canonical", lambda: gaming_context(work, "canonical"))
        migration = work / "source-migration"
        shutil.copytree(full / "source-migration", migration, ignore=shutil.ignore_patterns("*.txt", "*.log"))
        provenance = gate.read_json(migration / "provenance.json")
        provenance["beforeVersionCode"] = gate.CODE
        (migration / "provenance.json").write_text(json.dumps(provenance))
        reject("wrong-migration-baseline", lambda: gate.validate_migration(
            work, sha, gate.candidate_hashes(full)))
        tree = ET.parse(full / "android-tests.xml")
        suite = tree.getroot()
        case = next(c for c in suite.iter("testcase") if c.get("classname") == "dev.wut.browser.CloudPlayerDeviceTest")
        suite.append(copy.deepcopy(case))
        tree.write(work / "cases.xml")
        reject("duplicate-case", lambda: gate.cases(work / "cases.xml"))
        suite.remove(suite[-1])
        for element in ("failure", "skipped"):
            marker = ET.SubElement(case, element)
            tree.write(work / "cases.xml")
            reject("required-" + element, lambda: gate.validate_required_cases(gate.cases(work / "cases.xml")))
            case.remove(marker)
        suite.remove(case)
        tree.write(work / "cases.xml")
        reject("missing-case", lambda: gate.validate_required_cases(gate.cases(work / "cases.xml")))

    report = gate.read_json(next(Path("reports").rglob("streams-2-0.json")))
    expected = hashes(Path.cwd())
    reject("wrong-hash", lambda: validate_report(report, 2, 0, sha, {}))
    damaged = copy.deepcopy(report)
    damaged["checkpoints"][-1]["streams"][0] = damaged["checkpoints"][0]["streams"][0]
    reject("stalled-frames", lambda: validate_report(damaged, 2, 0, sha, expected))
    reject("missing-duration", lambda: validate_report(report, 2, 120, sha, expected))
    return rejected


def verify():
    sha = os.environ["GITHUB_SHA"]
    head, tree = subprocess.check_output(["git", "rev-parse", "HEAD", "HEAD^{tree}"], text=True).splitlines()
    require(head == sha and os.environ["ENDURANCE"] in {"true", "false"}, "Invalid source or endurance selection")
    full = root("android-device-test-evidence", "android-tests.json")
    older = root("android-api35-regression-evidence", "regression.json")
    canonical = gate.validate_evidence(full, sha, Path.cwd())
    api35 = gate.validate_api35_regression(older, sha, Path.cwd())
    cloud = validate_cloud("reports", sha, Path.cwd(), os.environ["ENDURANCE"] == "true")
    result = {"source": sha, "tree": tree, "runId": int(os.environ["GITHUB_RUN_ID"]),
              "attempt": int(os.environ["GITHUB_RUN_ATTEMPT"]), "cloudPlay": cloud,
              "cloudHost": validate_cloud_host(root("cloud-host", "cloud.xml"), sha),
              "fullSuite": canonical["fullSuite"], "api35Regression": api35["summary"]}
    result["negativeControls"] = negative_controls(full, sha)
    if os.environ.get("QUALIFY_SHARDS") == "true":
        result["shadowComparison"] = compare_shards(sha, full)
    Path("verified.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    verify()
