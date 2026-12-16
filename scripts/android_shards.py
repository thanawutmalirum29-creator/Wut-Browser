"""Qualification uses the release validators on the original lane directories."""
from importlib import import_module
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from android_inputs import APP, TEST, META, variants, PRODUCTION
from android_versions import GROUPS, UPGRADES, SHARDS
from merge_evidence import check, digest, git, REPO

gate = import_module("verify-release-evidence")


def partition(inventory, groups=GROUPS):
    owners = {}
    for name, classes in groups.items():
        for klass in classes:
            fqcn = "dev.wut.browser." + klass
            check(fqcn not in owners, f"Duplicate shard class: {klass}")
            owners[fqcn] = name
    check(set(owners) == {k for k, _ in inventory}, "Shard definitions differ from the reviewed source")
    return {lane: {case for case in inventory if owners[case[0]] == lane} for lane in groups}


def reparse(root, raw="instrumentation-raw", report="android-tests"):
    # Fail closed even if the runner process exited 0 or the XML was edited.
    with tempfile.TemporaryDirectory() as tmp:
        xml = Path(tmp, "report.xml")
        subprocess.run([sys.executable, "scripts/parse-instrumentation.py", root / (raw + ".txt"), xml],
                       check=True, stdout=subprocess.DEVNULL)
        check(gate.cases(xml) == gate.cases(root / (report + ".xml")) and
              gate.summary(xml.with_suffix(".json")) == gate.summary(root / (report + ".json")),
              f"Raw status records and JUnit differ: {report}")
    return gate.cases(root / (report + ".xml"))


def inventory(root, lane):
    cases = reparse(root)
    expected = partition(gate.source_cases(Path.cwd()))[lane]
    check(set(cases) == expected, f"Incorrect shard inventory: {lane}")
    return cases


def verify_bundle(root, item, source, tree, run, attempt):
    data = gate.read_json(root / "manifest.json")
    check((data["repository"], data["source"], data["tree"], data["run"], data["attempt"],
           data["tools"], data["buildType"]) == (REPO, source, tree, run, attempt, "36.0.0", "debug")
          and re.fullmatch("[0-9a-f]{64}", data["signer"]) and data["signer"] != PRODUCTION,
          "Foreign Android inputs")
    check(set(data["variants"]) == set(variants(source)), "Variant set changed")
    for name, (sha, version, code, fixtures, has_test) in variants(source).items():
        files = (APP, META, TEST) if has_test else (APP, META)
        check(data["variants"][name] == dict(source=sha, version=version, code=code, fixtures=fixtures,
              sha256={file: digest(root / name / file) for file in files}), "Android variant mismatch")
    return dict(manifest=data, digest=item["digest"], artifactId=item["id"])


def provider(root):
    version = re.search(r"Current WebView package \(name, version\): \(([\w.]+), ([0-9.]+)\)",
                        (root / "webview-provider.txt").read_text())
    check(version, "Missing WebView provider")
    return version.groups()


def verify_inputs(root, lane, bundle):
    check(gate.read_json(root / "build-inputs.json") == bundle, f"Wrong Android archive on {lane}")
    data = bundle["manifest"]
    hashes = {name: value["sha256"] for name, value in data["variants"].items()}
    if lane != "profile-upgrade":
        check(gate.read_json(root / "network-fixture-pki.json") == data["fixture"], "Unexpected TLS fixture")
        if lane == "api35-regression":
            older = gate.read_json(root / "regression.json")
            check(older["appApkSha256"] == hashes["fixture"][APP] and older["testApkSha256"] ==
                  hashes["fixture"][TEST] and digest(root / "apk-output-metadata.json") == hashes["fixture"][META],
                  "API 35 used different APKs")
        else:
            check(gate.candidate_hashes(root) == hashes["fixture"], "Unexpected candidate APK")
    if lane in ("canonical", "profile-upgrade"):
        result = gate.read_json(root / "profile-upgrade/result.json")
        check(result["baselineApkSha256"] == hashes["plain"][APP] and
              result["testApkSha256"] == hashes["plain"][TEST] and
              result["candidateApkSha256"] == hashes["plain-next"][APP], "Wrong profile upgrade build")
        for phase in ("seed", "preflight", "verify"):
            reparse(root / "profile-upgrade", phase + "-raw", phase + "-junit")
    if lane in ("canonical", "published-source-migration"):
        provenance = gate.read_json(root / "source-migration/provenance.json")
        check(provenance["baselineApkSha256"] == hashes["published"][APP] and
              provenance["matchingDebugSignerSha256"] == [data["signer"]], "Wrong migration APK or signer")
        for phase in ("baseline-seed", "baseline-preflight", "network-verify"):
            reparse(root / "source-migration", phase, phase)
    if lane in ("canonical", "same-source-upgrade"):
        check((root / "upgrade-candidate.sha256").read_text().strip() == hashes["fixture-next"][APP],
              "Wrong same-source upgrade build")
        for phase in ("upgrade-seed", "upgrade-preflight", "upgrade-verify"):
            reparse(root, phase, phase)


def validate_isolated(source, roots, bundle, reference_root, reference):
    check(set(roots) == set(GROUPS) | set(UPGRADES), "Missing or extra device lane")
    actual, devices = {}, {}
    for lane, root in roots.items():
        device = devices[lane] = gate.validate_device(root, source, lane)
        verify_inputs(root, lane, bundle)
        check(all(device[k] == reference[k] for k in ("androidApi", "abi", "sdkFull", "systemImagePackage",
              "systemImageRevision", "systemImageMetadataSha256")) and provider(root) == provider(reference_root)
              and (root / "device-fingerprint.txt").read_bytes() == (reference_root / "device-fingerprint.txt").read_bytes(),
              f"Device environment drift on {lane}")
        if lane in GROUPS:
            found = inventory(root, lane)
            check(actual.keys().isdisjoint(found), "Repeated instrumentation")
            actual.update(found)
    check(set(actual) == gate.source_cases(Path.cwd()), "Incomplete API 37 source coverage")
    gate.validate_required_cases(actual)
    gate.validate_localization(roots["localization"], actual)
    network = gate.read_json(roots["network-profiles"] / "network-test-evidence.json")
    for method, key in gate.NETWORK_CASES.items():
        check(actual.get(("dev.wut.browser.NetworkDeviceTest", method)) and
              network[key]["status"] == "passed" and network[key]["appVersion"] == gate.VERSION, key)
    check("tabs_and_switches" in gate.read_json(roots["browser-cloud"] / "main-suite-metrics.json"),
          "Missing browser population measurements")
    gate.validate_gaming(roots["controls"], actual, lane="controls")
    gate.validate_adaptive(roots["controls"], actual, lane="controls")
    gate.validate_profiles(roots["isolation"], actual, source, Path.cwd(), upgrade_root=roots["profile-upgrade"],
                           ui_root=roots["network-profiles"])
    migration = roots["published-source-migration"]
    gate.validate_migration(migration, source, gate.candidate_hashes(migration))
    gate.validate_same_source(roots["same-source-upgrade"])
    return actual, devices


def development(source, roots, bundle):
    """Run all isolated checks. Never issue a canonical comparison receipt."""
    reference = roots["browser-cloud"]
    device = gate.validate_device(reference, source, "browser-cloud")
    actual, _ = validate_isolated(source, roots, bundle, reference, device)
    return dict(tests=len(actual), passed=sum(actual.values()), skipped=len(actual)-sum(actual.values()))


def compare(source, roots, canonical, bundle):
    reference = gate.validate_device(canonical, source, "canonical")
    expected = reparse(canonical)
    actual, devices = validate_isolated(source, roots, bundle, canonical, reference)
    check(actual == expected, "Shard results differ from canonical")
    return dict(cases=len(actual), passed=sum(actual.values()), devices=devices,
                canonicalDevice=reference, equivalentInventory=True, releaseEvidence=False)


if __name__ == "__main__":
    op, lane = sys.argv[1:]
    check(lane == "canonical" or lane in SHARDS, "Unknown API 37 lane")
    if op == "selectors":
        if lane in GROUPS:
            partition(gate.source_cases(Path.cwd()))
            print(",".join("dev.wut.browser." + klass for klass in GROUPS[lane]))
    elif op == "check":
        cases = inventory(Path("evidence"), lane)
        if lane == "controls":
            # Surface a gesture or accessibility proof failure immediately.
            # The aggregate comparison independently rechecks the same files.
            gate.validate_gaming(Path("evidence"), cases, lane=lane)
            gate.validate_adaptive(Path("evidence"), cases, lane=lane)
    else:
        raise SystemExit("Expected selectors or check")
