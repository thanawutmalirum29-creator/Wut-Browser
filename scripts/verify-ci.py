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
from merge_evidence import REPO, api, Evidence
from android_versions import GROUPS, UPGRADES
from android_matrix import draft_android
import android_regression
import android_shards
from android_shards import compare, verify_inputs, verify_bundle, reparse
from cloud_evidence import workloads

spec = importlib.util.spec_from_file_location("gate", "scripts/verify-release-evidence.py")
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


def component(evidence, sha, tree, reports, group, *, endurance=False, qualify=False, development=False):
    folders = {}

    def producer(job):
        origin = evidence.for_job(job)
        origin.require_jobs([job], check_image=True)
        return origin

    def fetch(job, name, marker=None):
        origin = producer(job)
        folder = reports / name
        item = origin.download(name, folder)
        if marker:
            found = list(folder.rglob(marker))
            require(len(found) == 1, f"Missing or ambiguous {marker}")
            folder = found[0].parent
        folders[name] = folder
        return origin, item, folder

    if group == "cloud":
        from impact import CLOUD_PLAY
        for shard in CLOUD_PLAY:
            producer(shard)
        for count, minutes in workloads(endurance):
            job = f"cloud-endurance-{minutes}" if minutes else f"cloud-smoke-{count}"
            fetch(job, f"cloud-streams-{count}-{minutes}")
        return ({"cloudPlay": validate_cloud(reports, sha, Path.cwd(), endurance)}, folders)
    if group == "host":
        host, _, directory = fetch("cloud-host", "cloud-host", "cloud.xml")
        host.require_steps("cloud-host", ["Public Gateway, owner recovery and impaired network",
                                          "Verify relay-only video on loopback", "Build and restart the container host",
                                          "Check Cloud Host evidence"])
        return ({"cloudHost": validate_cloud_host(directory, sha, tree)}, folders)

    require(group == "android", "Unknown group")
    build, archive, directory = fetch("build", "android-inputs")
    build.require_steps("build", ["Build and verify", "Prepare immutable device inputs", "Upload device inputs"])
    bundle = verify_bundle(directory, archive, sha, tree, evidence.run["id"], build.attempt)
    gate.fetch_checks(producer, reports / "checks", Path.cwd())
    if development:
        older, isolated = {}, {}
        for group_name in android_regression.GROUPS:
            _, _, older[group_name] = fetch("device-api35-" + group_name, "draft-api35-" + group_name, "regression.json")
        for lane in (*GROUPS, *UPGRADES):
            _, _, isolated[lane] = fetch("device-api37-" + lane, "shadow-" + lane, "device-run.json")
        counts = {"api35": android_regression.verify_groups(older, sha, bundle),
                  "api37": android_shards.development(sha, isolated, bundle)}
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
            print("### Draft checks only · full Android qualification runs on review", file=out)
            for api_level, row in counts.items():
                print(f"- {api_level} · {row['tests']} cases · {row['passed']} passed · {row['skipped']} skipped", file=out)
        return {"development": counts, "releaseEvidence": False}, {
            **isolated, **{"api35-" + name: root for name, root in older.items()}}
    _, _, full = fetch("device-tests", "android-device-test-evidence", "android-tests.json")
    _, _, older = fetch("device-tests-api35-regression", "android-api35-regression-evidence", "regression.json")
    for name, folder in (("canonical", full), ("api35-regression", older)):
        verify_inputs(folder, name, bundle)
        reparse(folder)
    canonical = gate.validate_evidence(full, sha, Path.cwd())
    api35 = gate.validate_api35_regression(older, sha, Path.cwd())
    result = {"fullSuite": canonical["fullSuite"], "api35Regression": api35["summary"]}
    roots = {}
    if qualify:
        for lane in (*GROUPS, *UPGRADES):
            _, _, roots[lane] = fetch("device-api37-" + lane, "shadow-" + lane, "device-run.json")
        result["shadowComparison"] = compare(sha, roots, full, bundle)
    return result, dict(roots, canonical=full, **{"api35-regression": older})


def timings(roots, comparison):
    rows = {}
    for lane, directory in roots.items():
        device = gate.read_json(directory / ("regression.json" if lane.startswith("api35-") else "device-run.json"))
        rows[lane] = (device["finishedEpochMs"] - device["startedEpochMs"]) / 1000
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
        print("### Android device phases\n\nLane | Measured seconds\n---|---:", file=out)
        for name, seconds in rows.items():
            print(f"{name} | {seconds:.3f}", file=out)
        if comparison:
            print("\nAll isolated cases matched. Canonical evidence remains required.", file=out)
        print("\nThese times exclude setup and queueing. Use the completed jobs API for runner minutes.", file=out)
    return rows


def negative_controls(full, sha, android_source):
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
                  "head_commit": {"message": "[publish-stable-v0.7.0] Release Wut Browser"}}
    require(gate.require_endurance("stable", designated) == "smoke",
            "0.7.0 requires the owner-approved five short Cloud measurements")
    reject("preview-publication", lambda: gate.require_endurance("preview", designated))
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
            work, android_source, gate.candidate_hashes(full)))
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
    damaged = copy.deepcopy(report)
    damaged["inputs"][1].insert(0, "tap")
    reject("duplicate-tap", lambda: validate_report(damaged, 2, 0, sha, expected))
    damaged = copy.deepcopy(report)
    damaged["inputs"][0].reverse()
    reject("reversed-input", lambda: validate_report(damaged, 2, 0, sha, expected))
    reject("missing-duration", lambda: validate_report(report, 2, 120, sha, expected))
    return rejected


def verify():
    sha = os.environ["GITHUB_SHA"]
    head, tree = subprocess.check_output(["git", "rev-parse", "HEAD", "HEAD^{tree}"], text=True).splitlines()
    require(head == sha and os.environ["ENDURANCE"] in {"smoke", "preview", "stable"}, "Invalid source or endurance selection")
    qualify = os.environ.get("QUALIFY_SHARDS") == "true"
    from impact import validate, identity
    run_id = int(os.environ["GITHUB_RUN_ID"])
    run = api(f"actions/runs/{run_id}")
    require(run["id"] == run_id and run["repository"]["full_name"] == REPO
            and run["run_attempt"] == int(os.environ["GITHUB_RUN_ATTEMPT"])
            and run["path"] == ".github/workflows/ci.yml", "Unexpected CI run")
    evidence = Evidence(run)
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    development = draft_android(run["event"], event, os.environ["ENDURANCE"])
    plan = evidence.for_job("evidence")
    plan.download("source", Path("decision"))
    data = gate.read_json(Path("decision/source.json"))
    require(data["run"] == run_id and data["attempt"] == plan.attempt and data["commit"] == head
            and data["tree"] == tree and data["mode"] in ("test", "incremental")
            and data["workflow"] == "ci" and data["platform"] is None, "Invalid aggregate decision")
    evidence.downloaded.clear()
    result = {"source": sha, "tree": tree, "runId": run_id, "attempt": evidence.attempt,
              "reused": data.get("reused", {})}
    if development:
        require("android" not in result["reused"], "Draft Android requires fresh isolated results")
    result["proofs"] = {}
    result["channel"] = os.environ["ENDURANCE"]
    for group in ("android", "cloud", "host"):
        before = set(evidence.downloaded)
        pinned = result["reused"].get(group)
        directory = Path("reports") / group
        if pinned:
            require(run["event"] == "pull_request" and data["mode"] == "incremental" and
                    data["environment"]["ImageVersion"] == os.environ["ImageVersion"] and
                    (group != "cloud" or os.environ["ENDURANCE"] == "smoke"), "PR reuse outside its environment")
            _, (value, roots) = validate(event, data, group, directory, pinned,
                                         qualify=group == "android" and qualify)
        else:
            value, roots = component(evidence, sha, tree, directory, group,
                                     endurance=os.environ["ENDURANCE"], qualify=qualify, development=development)
        if data.get("suites"):
            artifacts = {k: v for k, v in evidence.downloaded.items() if k not in before}
            result["proofs"][group] = pinned["proof"] if pinned else identity(data["suites"][group], artifacts)
        result.update(value)
        if group == "android":
            if not development:
                full = roots["canonical"]
            result["deviceSeconds"] = timings(roots, qualify and not development)
        status = "REUSED" if pinned else "TESTED"
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
            print(f"\n**{group} · {status}** · source " + (pinned["source"] if pinned else head), file=out)
    if not development:
        result["negativeControls"] = negative_controls(
            full, result["reused"].get("cloud", {}).get("source", sha),
            result["reused"].get("android", {}).get("source", sha))
    result["artifacts"] = evidence.downloaded
    Path("verified.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    verify()
