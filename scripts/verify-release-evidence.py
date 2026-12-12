#!/usr/bin/env python3
"""Fetch and require full, successful Android evidence for the exact release commit."""
import argparse
import json
import re
import subprocess
from pathlib import Path
from xml.etree import ElementTree as ET


REPOSITORY = "thanawutmalirum29-creator/Wut-Browser"
BASELINE_SOURCE = "33e56de09b5e8bc87579efe39e6ad55034e1d5b6"
NETWORK_CASES = {
    "systemAndManualProxyUseRealTlsAndKeepTheExistingDocument": "https_wss_route_changes",
    "isolatedProfileStoresAndWebViewsSurviveBothRouteChanges": "profile_storage_route_changes",
    "failedHttpSubresourceRetainsThePageAndSanitizesItsIssue": "subresource_failure",
    "untrustedCertificateNeverLoadsOwnedHttpContent": "untrusted_tls",
    "untrustedTlsSubresourceDoesNotDisconnectTheHealthyDocument": "tls_subresource_failure",
    "rejectedManualTunnelNeverFallsBackToTheOrigin": "manual_proxy_no_fallback",
    "nativeDiagnosticsCompletesRealConnectAndTlsWithoutFetchingContent": "native_tls_diagnostic",
    "nativeDiagnosticRejectsUntrustedTls": "native_untrusted_tls",
    "cancellingTheNativeProbeClosesItsStalledTunnel": "diagnostic_cancellation",
    "updaterUsesTheSelectedProxyAndStopsOnItsRejection": "updater_proxy_route",
    "closingUpdaterCancelsItsStalledConnectionAndPreventsFutureRequests": "updater_cancellation",
    "unavailableSavedModeBlocksInitialWebViewsUntilExplicitSystemSelection": "saved_unavailable_route",
}


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def read_json(path):
    require(path.is_file(), f"Required evidence is missing: {path}")
    return json.loads(path.read_text())


def summary(path, single=False):
    value = read_json(path)
    require(value.get("runnerCompleted") is True and value.get("incompleteTests") == 0,
            f"Incomplete Android runner: {path}")
    require(value.get("failed") == 0 and value.get("passed", 0) > 0, f"Android test failure: {path}")
    require(value.get("tests") == value.get("passed", 0) + value.get("skipped", 0),
            f"Inconsistent Android test counts: {path}")
    if single:
        require(value.get("tests") == value.get("passed") == 1 and value.get("skipped") == 0,
                f"Upgrade phase did not actually pass: {path}")
    return value


def cases(path):
    require(path.is_file(), f"Required JUnit evidence is missing: {path}")
    root = ET.parse(path).getroot()
    require(not root.findall(".//failure") and not root.findall(".//error"), f"JUnit failure: {path}")
    found = {}
    for case in root.iter("testcase"):
        key = (case.get("classname"), case.get("name"))
        require(key not in found, f"Duplicate JUnit test result: {key}")
        found[key] = case.find("skipped") is None
    require(found, f"Empty JUnit evidence: {path}")
    return found


def marker_values(record, label):
    storage = record.get("storage", {})
    values = [storage.get(key) for key in ("local", "cookie", "indexed", "cache")]
    require(all(isinstance(value, str) and value for value in values) and len(set(values)) == 1,
            f"All four storage markers must match: {label}")
    return values[0]


def validate_localization(evidence, actual):
    require(actual.get(("dev.wut.browser.LocalizationDeviceTest",
                        "persistedEnglishAndThaiRenderTheMenuAndNetworkExplanations")) is True,
            "Rendered English/Thai localization test must pass without a skip")
    folder = evidence / "localization"
    result = read_json(folder / "evidence.json")
    require(result.get("status") == "passed" and result.get("originalSessionRestored") is True,
            "Localization test or original-session restoration failed")
    require(result.get("fixtureUrl") == "https://appassets.androidplatform.net/test/index.html"
            and all(result.get(key) is False for key in ("externalNavigation", "networkProbeStarted", "proxyApplied")),
            "Localization evidence must describe the owned fixture without a probe or route change")
    rows = result.get("languages", [])
    require(isinstance(rows, list) and len(rows) == 2 and {row.get("language") for row in rows} == {"en", "th"},
            "Localization evidence must contain exactly English and Thai")
    labels = {
        "en": {"menu": {"Games & favorites", "Browser profiles", "Performance monitor",
                        "Network & connection checks", "Settings & updates"},
               "network": {"Network", "Connection", "Android network", "Android VPN", "Connection mode",
                           "Follow Android · default", "Administrator-approved HTTP proxy", "Check the selected website"},
               "supported": {"Proxy host or IP", "Port"},
               "unsupported": {"This WebView does not support app proxy overrides. System networking remains available."}},
        "th": {"menu": {"เกมและรายการโปรด", "โปรไฟล์เบราว์เซอร์", "ตรวจประสิทธิภาพ",
                        "เครือข่ายและตรวจการเชื่อมต่อ", "ตั้งค่าและอัปเดต"},
               "network": {"เครือข่าย", "สถานะการเชื่อมต่อ", "เครือข่าย Android", "VPN ของ Android", "โหมดการเชื่อมต่อ",
                           "ตามการตั้งค่า Android · ค่าเริ่มต้น", "HTTP Proxy ที่ผู้ดูแลอนุญาต", "ตรวจการเชื่อมต่อเว็บไซต์ที่เลือก"},
               "supported": {"ชื่อโฮสต์หรือ IP ของ Proxy", "พอร์ต"},
               "unsupported": {"WebView รุ่นนี้ไม่รองรับการตั้ง Proxy ภายในแอป ยังใช้เครือข่ายตามระบบ Android ได้"}},
    }
    for row in rows:
        language = row["language"]
        require(row.get("status") == "passed" and row.get("persistedLanguage") == language
                and row.get("restoredLanguage") == language, f"Persisted/restored locale did not pass: {language}")
        require(row.get("sameDocumentAndWebView") is True and row.get("appliedMode") == "SYSTEM"
                and row.get("probeStatus") == "IDLE", f"Localization changed the document or route: {language}")
        supported = row.get("proxyOverrideSupported")
        require(type(supported) is bool, f"Missing actual proxy capability: {language}")
        explanation = "supported_manual_proxy_draft" if supported else "unsupported_proxy_override_system_available"
        require(row.get("capabilityExplanation") == explanation, f"Wrong capability explanation: {language}")
        expected = labels[language]
        require(expected["menu"].issubset(set(row.get("renderedMenuLabels", []))), f"Missing rendered menu labels: {language}")
        branch = expected["supported" if supported else "unsupported"]
        require((expected["network"] | branch).issubset(set(row.get("renderedNetworkLabels", []))),
                f"Missing rendered Network/capability labels: {language}")
        for kind, suffix in (("menuCapture", "-menu"), ("networkCapture", "")):
            metadata = row.get(kind, {})
            for extension, field in (("xml", "hierarchy"), ("png", "screenshot")):
                require(metadata.get(field) == f"files/localization-{language}{suffix}.{extension}",
                        f"Wrong localization capture provenance: {language} {kind}")
                capture = folder / f"{language}{suffix}.{extension}"
                require(capture.is_file(), f"Missing localization capture: {capture}")
                if extension == "xml":
                    require(ET.parse(capture).getroot().find(".//node") is not None, f"Empty UI hierarchy: {capture}")
                else:
                    require(capture.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), f"Invalid screenshot: {capture}")
    return {"status": "passed", "languages": ["en", "th"], "originalSessionRestored": True,
            "sdk": result.get("sdk"), "webViewVersion": result.get("webViewVersion"), "visualReviewRequired": True}


def validate_evidence(evidence, source_sha, source_root):
    ordinary = summary(evidence / "android-tests.json")
    actual = cases(evidence / "android-tests.xml")
    require(len(actual) == ordinary["tests"] and sum(actual.values()) == ordinary["passed"],
            "JUnit XML and full-suite summary disagree")
    expected = set()
    for path in (source_root / "app/src/androidTest/java").rglob("*Test.kt"):
        source = path.read_text()
        package = re.search(r"^package\s+([\w.]+)", source, re.M)
        klass = re.search(r"\bclass\s+(\w+)", source)
        methods = re.findall(r"@Test\s+fun\s+(\w+)\s*\(", source)
        require(package is not None and klass is not None, f"Cannot inventory Android test source: {path}")
        expected.update((f"{package[1]}.{klass[1]}", method) for method in methods)
    require(expected and set(actual) == expected, "Evidence must contain every Android test from this exact source")
    localization = validate_localization(evidence, actual)
    network = read_json(evidence / "network-test-evidence.json")
    for method, key in NETWORK_CASES.items():
        require(actual.get(("dev.wut.browser.NetworkDeviceTest", method)) is True,
                f"Critical network test did not pass (skips are insufficient): {method}")
        require(network.get(key, {}).get("status") == "passed" and network[key].get("appVersion") == "0.1.2",
                f"Missing current network scenario evidence: {key}")
    packaging = read_json(evidence / "network-fixture-packaging.json")
    require(packaging.get("fixtureCaPresent") is True and packaging.get("fixtureConfigPresent") is True
            and packaging.get("privateFixtureKeysInApp") is False, "Runtime fixture packaging was not verified")
    for name, method in (("seed", "seedUpgradeData"), ("preflight", "verifySeedBeforeUpgrade"),
                         ("verify", "verifyUpgradeData")):
        summary(evidence / f"upgrade-{name}.json", single=True)
        require(cases(evidence / f"upgrade-{name}.xml") == {("dev.wut.browser.UpgradeDeviceTest", method): True},
                f"Wrong same-source upgrade test: {name}")
    before = read_json(evidence / "upgrade-observations-preflight.json")
    after = read_json(evidence / "upgrade-observations-verify.json")
    require(before.get("installedVersionCode") == 3 and after.get("installedVersionCode") == 4,
            "Same-source upgrade must demonstrate code 3 to code 4")
    require(marker_values(before, "upgrade preflight") == marker_values(after, "upgrade verify"),
            "Same-source upgrade changed the stored markers")
    migration = evidence / "source-migration"
    for name, method in (("baseline-seed", "seedUpgradeData"), ("baseline-preflight", "verifySeedBeforeUpgrade"),
                         ("network-verify", "verifyBaselineSourceMigration")):
        summary(migration / f"{name}.json", single=True)
        require(cases(migration / f"{name}.xml") == {("dev.wut.browser.UpgradeDeviceTest", method): True},
                f"Wrong actual-source migration test: {name}")
    provenance = read_json(migration / "provenance.json")
    require(provenance.get("baselineSource") == BASELINE_SOURCE and provenance.get("networkSource") == source_sha,
            "Migration source commits do not match the published baseline and exact release source")
    require(provenance.get("beforeVersionCode") == 2 and provenance.get("afterVersionCode") == 3,
            "Migration must demonstrate published source code 2 to code 3")
    require(provenance.get("baselineProductionAndTestSourcesUnmodified") is True,
            "Migration must use the unmodified published baseline sources")
    checkpoint = read_json(migration / "baseline-checkpoint.json")
    observations = read_json(migration / "observations.json")
    require(marker_values(observations, "actual-source migration") == checkpoint.get("marker"),
            "Migration markers do not match the baseline checkpoint")
    require(observations.get("beforeVersionCode") == 2 and observations.get("afterVersionCode") == 3
            and observations.get("afterVersionName") == "0.1.2" and observations.get("networkMode") == "SYSTEM"
            and observations.get("restoredTabCount") == 8, "Migration observations do not demonstrate v0.1.2 restoration")
    return {"fullSuite": ordinary, "requiredNetworkScenarios": sorted(NETWORK_CASES.values()),
            "localization": localization,
            "sameSourceUpgrade": "passed_code_3_to_4", "actualSourceMigration": "passed_code_2_to_3",
            "baselineSource": BASELINE_SOURCE,
            "scope": "Exact-source debug instrumentation; production signer/install-r has a separate release gate"}


def gh_json(endpoint):
    return json.loads(subprocess.check_output(["gh", "api", endpoint], text=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--source-sha", required=True)
    parser.add_argument("--download-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    require(re.fullmatch(r"[1-9][0-9]*", args.run_id), "Invalid CI run ID")
    require(re.fullmatch(r"[0-9a-f]{40}", args.source_sha), "Invalid release source commit")
    require(not args.download_dir.exists(), "Evidence download directory must be fresh")
    source_root = Path(__file__).resolve().parent.parent
    checked_out = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True, cwd=source_root).strip()
    require(checked_out == args.source_sha, "Evidence verifier must run from the exact release source")
    run = gh_json(f"repos/{REPOSITORY}/actions/runs/{args.run_id}")
    require(run.get("status") == "completed" and run.get("conclusion") == "success", "CI run did not finish successfully")
    require(run.get("head_sha") == args.source_sha, "CI run belongs to a different source commit")
    require(run.get("path") == ".github/workflows/ci.yml" and run.get("event") in ("push", "workflow_dispatch"),
            "Evidence must come from the repository's full Android CI workflow")
    require(run.get("repository", {}).get("full_name") == REPOSITORY
            and run.get("head_repository", {}).get("full_name") == REPOSITORY, "CI evidence came from another repository")
    jobs = gh_json(f"repos/{REPOSITORY}/actions/runs/{args.run_id}/jobs?filter=latest&per_page=100").get("jobs", [])
    for name in ("build", "device-tests"):
        require(any(job.get("name") == name and job.get("conclusion") == "success" for job in jobs),
                f"Required successful CI job is absent: {name}")
    artifacts = gh_json(f"repos/{REPOSITORY}/actions/runs/{args.run_id}/artifacts?per_page=100").get("artifacts", [])
    selected = [item for item in artifacts if item.get("name") == "android-device-test-evidence" and not item.get("expired")]
    require(len(selected) == 1, "Expected one unexpired device evidence artifact")
    artifact = selected[0]
    require(artifact.get("workflow_run", {}).get("head_sha") == args.source_sha, "Artifact source differs from release source")
    subprocess.run(["gh", "run", "download", args.run_id, "--repo", REPOSITORY,
                    "--name", artifact["name"], "--dir", str(args.download_dir)], check=True)
    roots = [path.parent for path in args.download_dir.rglob("android-tests.json")]
    require(len(roots) == 1, "Full controlled-suite artifact is absent or ambiguous (migration-only is insufficient)")
    result = validate_evidence(roots[0], args.source_sha, source_root)
    result.update({"status": "verified", "source": args.source_sha, "runId": int(args.run_id),
                   "runUrl": run["html_url"], "runAttempt": run.get("run_attempt"),
                   "artifactId": artifact["id"], "artifactDigest": artifact.get("digest")})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
