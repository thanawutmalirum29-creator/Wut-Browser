#!/usr/bin/env python3
"""Fetch and require full, successful Android evidence for the exact release commit."""
import argparse
from merge_evidence import Evidence, api, git, verify_pr, verify_run
import hashlib
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from android_versions import BASELINE_SOURCE, BASELINE_CODE, BASELINE_VERSION, CODE, VERSION, NEXT_CODE, SEQUENCE, SHARDS
from cloud_evidence import stage_image, validate_cloud, workloads, release_workload, require_release_measurements
from desktop_evidence import WEB_ARCHIVE, stage_release, validate_cloud_host
from profile_evidence import INDEPENDENT_CASES, OPERATION_CASES, validate_operations, validate_profiles, validate_popup, validate_profile_ui
from gaming_evidence import validate_gaming, validate_adaptive


REPOSITORY = "thanawutmalirum29-creator/Wut-Browser"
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
REGRESSION_CASES = {
    "BrowserDeviceTest": {"sameProfileSharesStorageAndDifferentProfilesIsolateStorage",
        "splitVisibilityAndOrientationKeepTheSameDocuments",
        "backgroundResumeAndMemoryPressureDoNotUnloadVisibleOrProtectedTabs",
        "metadataRestoresAfterActivityRecreationWithSameProfileAndTabSettings",
        "rendererTerminationIsReportedAndRecoveryRequiresExplicitAction"},
    "AdaptiveDeviceTest": None, "SessionStoreDeviceTest": None,
    "NetworkDeviceTest": {"isolatedProfileStoresAndWebViewsSurviveBothRouteChanges"},
    "LocalizationDeviceTest": None, "ProfileLocalizationDeviceTest": None,
    "IndependentSessionDeviceTest": None, "ProfileOperationDeviceTest": None,
    "GamingControlsDeviceTest": None, "CloudPlayerDeviceTest": None, "UnifiedCloudDeviceTest": None,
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


def fetch_checks(job, directory, source_root):
    """Bind each report to the successful producer, even after partial reruns."""
    for name in ("core", "app", "lint"):
        producer = job("android-" + name)
        producer.require_steps("android-" + name, ["Run Android check", "Upload Android reports"])
        producer.download("android-" + name, directory / name)
    validate_units(directory, source_root)


def validate_units(directory, source_root):
    """Require all Kotlin unit tests, including backtick names, across both modules."""
    for component in ("app", "core"):
        expected, actual = set(), set()
        for path in (source_root / component / "src/test").rglob("*Test.kt"):
            source = path.read_text(encoding="utf-8")
            package = re.search(r"^package\s+([\w.]+)", source, re.M)
            methods = re.findall(r"@Test\s+fun\s+(`[^`]+`|\w+)\s*\(", source)
            require(package and methods and len(methods) == source.count("@Test"),
                    f"Cannot inventory unit tests in {path}")
            expected.update((f"{package[1]}.{path.stem}", name.strip("`")) for name in methods)
        for report in (directory / component).rglob("TEST-*.xml"):
            found = cases(report)
            require(all(found.values()) and actual.isdisjoint(found), f"Skipped or repeated units in {report}")
            actual.update(found)
        require(expected and actual == expected, f"Unit evidence differs from {component} source")


def marker_values(record, label):
    storage = record.get("storage", {})
    values = [storage.get(key) for key in ("local", "cookie", "indexed", "cache")]
    require(all(isinstance(value, str) and value for value in values) and len(set(values)) == 1,
            f"All four storage markers must match: {label}")
    return values[0]


def source_cases(source_root):
    expected = set()
    for path in (source_root / "app/src/androidTest/java").rglob("*Test.kt"):
        source = path.read_text()
        package = re.search(r"^package\s+([\w.]+)", source, re.M)
        klass = re.search(r"\bclass\s+(\w+)", source)
        methods = re.findall(r"@Test\s+fun\s+(\w+)\s*\(", source)
        require(package and klass and methods and len(methods) == source.count("@Test") and
                len(methods) == len(set(methods)) and klass[1] == path.stem,
                f"Cannot inventory Android test source: {path}")
        expected.update((f"{package[1]}.{klass[1]}", method) for method in methods)
    require(expected, "No Android test source inventory")
    return expected


def regression_cases(source_root):
    expected = set()
    inventory = source_cases(source_root)
    for klass, methods in REGRESSION_CASES.items():
        available = {case for case in inventory if case[0] == f"dev.wut.browser.{klass}"}
        require(available, f"Missing regression source class: {klass}")
        if methods is not None:
            required = {(f"dev.wut.browser.{klass}", method) for method in methods}
            require(required.issubset(available), f"Missing focused regression source methods: {klass}")
            available = required
        if klass == "IndependentSessionDeviceTest":
            available.discard((f"dev.wut.browser.{klass}", "matchedTwoFourEightMatricesRetainAllStoresWorkersAndDocuments"))
        expected.update(available)
    return expected


def validate_api35_device(evidence, source_sha, group="all"):
    result = read_json(evidence / "regression.json")
    require(result.get("status") == "passed" and result.get("finishedStage") == "complete"
            and result.get("exitCode") == 0 and result.get("source") == source_sha
            and result.get("group", "all") == group
            and result.get("lane") == "api35-regression" and result.get("androidApi") == 35 and result.get("abi") == "x86_64"
            and result.get("fullControlledSuite") is False and result.get("externalGameNavigation") is False
            and result.get("instrumentationTimeoutSeconds") == 2100
            and result.get("appVersion") == VERSION and result.get("versionCode") == CODE,
            "API35 regression is incomplete or belongs to another source/version")
    image_path = evidence / "emulator-image-package.xml"
    require(image_path.is_file() and hashlib.sha256(image_path.read_bytes()).hexdigest() == result.get("systemImageMetadataSha256")
            and result.get("systemImagePackage") == "system-images;android-35;google_apis;x86_64",
            "API35 emulator provenance is missing")


def validate_api35_regression(evidence, source_sha, source_root):
    validate_api35_device(evidence, source_sha)
    expected = regression_cases(source_root)
    ordinary = summary(evidence / "android-tests.json")
    actual = cases(evidence / "android-tests.xml")
    selected = read_json(evidence / "selected-cases.json")
    require(len(selected) == len(expected) and {(row.get("class"), row.get("method")) for row in selected} == expected
            and set(actual) == expected and len(actual) == ordinary["tests"]
            and sum(actual.values()) == ordinary["passed"], "API35 selected source cases and actual runner disagree")
    details = validate_api35_observations(actual, evidence, evidence, evidence, evidence)
    return {"status": "passed", "source": source_sha, "androidApi": 35, "summary": ordinary, **details}


def validate_api35_observations(actual, evidence, controls, display, languages):
    """Validate each observation at its original location, without merging device files."""
    operations = validate_operations(evidence, actual, required=False)
    allowed_skips = {("dev.wut.browser.BrowserDeviceTest", "rendererTerminationIsReportedAndRecoveryRequiresExplicitAction")}
    if operations["status"] == "unsupported":
        allowed_skips.update(("dev.wut.browser.ProfileOperationDeviceTest", method) for method in OPERATION_CASES)
    require({case for case, passed in actual.items() if not passed}.issubset(allowed_skips),
            "API35 skipped a required regression")
    independent = read_json(evidence / "independent-session-evidence.json")
    focused = {method: key for method, key in INDEPENDENT_CASES.items()
               if method != "matchedTwoFourEightMatricesRetainAllStoresWorkersAndDocuments"}
    require({method for klass, method in actual if klass == "dev.wut.browser.IndependentSessionDeviceTest"} == set(focused),
            "An independent-profile regression lacks a machine-readable evidence contract")
    for method, key in focused.items():
        row = independent.get(key, {})
        require(actual.get(("dev.wut.browser.IndependentSessionDeviceTest", method)) is True
                and row.get("status") == "passed" and row.get("requiredMultiProfileObserved") is True,
                f"Missing older-provider independent result: {key}")
    popup = validate_popup(evidence, independent["popup_profile_sharing"])
    gaming = validate_gaming(controls, actual, lane="api35-regression")
    adaptive = validate_adaptive(display, actual, lane="api35-regression")
    profile_ui = validate_profile_ui(languages, actual, required=False)
    network = read_json(display / "network-test-evidence.json").get("profile_storage_route_changes", {})
    require(network.get("status") == "passed" and network.get("appVersion") == VERSION,
            "API35 profile storage and route-change regression did not pass")
    return {"profileOperations": operations, "websitePopup": popup,
            "gamingControls": gaming, "adaptiveControls": adaptive, "localization": validate_localization(languages, actual),
            "profileUi": profile_ui,
            "scope": "Focused older-provider regression; unsupported native operations remain explicitly skipped"}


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
        "en": {"menu": {"Games & favorites", "Cloud Play", "Browser profiles", "Performance monitor",
                        "Network & connection checks", "Settings & updates"},
               "network": {"Network", "Connection", "Android network", "Android VPN", "Connection mode",
                           "Follow Android · default", "Administrator-approved HTTP proxy", "Check the selected website"},
               "supported": {"Proxy host or IP", "Port"},
               "unsupported": {"This WebView does not support app proxy overrides. System networking remains available."}},
        "th": {"menu": {"เกมและรายการโปรด", "เล่นบนคลาวด์", "โปรไฟล์เบราว์เซอร์", "ตรวจประสิทธิภาพ",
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
        require(row.get("cloudReceiverReturnedToDocument") is True and row.get("sameDocumentAndWebView") is True
                and row.get("appliedMode") == "SYSTEM"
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


def validate_required_cases(actual):
    # Migration methods use assumptions only in the normal full suite. Their
    # separately instrumented phases must each pass with no skips below.
    separate = {"dev.wut.browser.UpgradeDeviceTest", "dev.wut.browser.ProfileUpgradeDeviceTest",
                "dev.wut.browser.OfficialGameSmokeDeviceTest"}
    unexpected = [case for case, passed in actual.items() if not passed and case[0] not in separate]
    require(not unexpected, f"Required Android cases were skipped: {unexpected}")
    require(actual.get(("dev.wut.browser.CloudPlayerDeviceTest", "packagedReceiverKeepsDocumentAcrossResize")) is True,
            "Missing Android Cloud Play resize proof")


def validate_device(evidence, source_sha, lane):
    device = read_json(evidence / "device-run.json")
    require(device.get("status") == "passed" and device.get("finishedStage") == "complete" and device.get("exitCode") == 0
            and device.get("source") == source_sha and device.get("lane") == lane
            and str(device.get("serial", "")).startswith("emulator-")
            and device["finishedEpochMs"] > device["startedEpochMs"]
            and device.get("androidApi") == 37 and device.get("abi") == "x86_64"
            and device.get("requiredProfileOperations") is True and device.get("profileCapabilitiesMustActuallyPass") is True,
            "Device provenance is incomplete or belongs to another source/provider lane")
    image_path = evidence / "emulator-image-package.xml"
    require(image_path.is_file() and hashlib.sha256(image_path.read_bytes()).hexdigest() == device.get("systemImageMetadataSha256")
            and device.get("systemImagePackage") == "system-images;android-37.0;google_apis;x86_64",
            "API 37 emulator image provenance is missing")
    image = ET.parse(image_path).getroot()
    require(any(item.tag.rsplit("}", 1)[-1] == "localPackage" and item.get("path") == device["systemImagePackage"]
                for item in image.iter()), "API 37 emulator metadata describes another package")
    sequence = SEQUENCE if lane == "canonical" else [SHARDS[lane]]
    require(device.get("sequence") == sequence, "Incorrect device proof sequence")
    return device


def candidate_hashes(evidence):
    preserved = read_json(evidence / "preserved-candidate-inputs.json")
    require(set(preserved) == {"app-debug.apk", "app-debug-androidTest.apk", "output-metadata.json"}
            and all(re.fullmatch(r"[0-9a-f]{64}", value) for value in preserved.values()),
            "Missing candidate app/test/metadata input hashes")
    return preserved


def validate_full(evidence, source_root):
    ordinary = summary(evidence / "android-tests.json")
    actual = cases(evidence / "android-tests.xml")
    require(len(actual) == ordinary["tests"] and sum(actual.values()) == ordinary["passed"],
            "JUnit XML and full-suite summary disagree")
    expected = source_cases(source_root)
    require(expected and set(actual) == expected, "Evidence must contain every Android test from this exact source")
    validate_required_cases(actual)
    localization = validate_localization(evidence, actual)
    network = read_json(evidence / "network-test-evidence.json")
    for method, key in NETWORK_CASES.items():
        require(actual.get(("dev.wut.browser.NetworkDeviceTest", method)) is True,
                f"Critical network test did not pass (skips are insufficient): {method}")
        require(network.get(key, {}).get("status") == "passed" and network[key].get("appVersion") == VERSION,
                f"Missing current network scenario evidence: {key}")
    packaging = read_json(evidence / "network-fixture-packaging.json")
    require(packaging.get("fixtureCaPresent") is True and packaging.get("fixtureConfigPresent") is True
            and packaging.get("privateFixtureKeysInApp") is False, "Runtime fixture packaging was not verified")
    return ordinary, actual, localization


def validate_same_source(evidence):
    for name, method in (("seed", "seedUpgradeData"), ("preflight", "verifySeedBeforeUpgrade"),
                         ("verify", "verifyUpgradeData")):
        summary(evidence / f"upgrade-{name}.json", single=True)
        require(cases(evidence / f"upgrade-{name}.xml") == {("dev.wut.browser.UpgradeDeviceTest", method): True},
                f"Wrong same-source upgrade test: {name}")
    before = read_json(evidence / "upgrade-observations-preflight.json")
    after = read_json(evidence / "upgrade-observations-verify.json")
    require(before.get("installedVersionCode") == CODE and after.get("installedVersionCode") == NEXT_CODE,
            f"Same-source upgrade must demonstrate code {CODE} to code {NEXT_CODE}")
    require(marker_values(before, "upgrade preflight") == marker_values(after, "upgrade verify"),
            "Same-source upgrade changed the stored markers")


def validate_migration(evidence, source_sha, preserved):
    migration = evidence / "source-migration"
    for name, method in (("baseline-seed", "seedUpgradeData"), ("baseline-preflight", "verifySeedBeforeUpgrade"),
                         ("network-verify", "verifyBaselineSourceMigration")):
        summary(migration / f"{name}.json", single=True)
        require(cases(migration / f"{name}.xml") == {("dev.wut.browser.UpgradeDeviceTest", method): True},
                f"Wrong actual-source migration test: {name}")
    provenance = read_json(migration / "provenance.json")
    require(provenance.get("baselineSource") == BASELINE_SOURCE and provenance.get("networkSource") == source_sha,
            "Migration source commits do not match the published baseline and exact release source")
    require(provenance.get("beforeVersionCode") == BASELINE_CODE and provenance.get("afterVersionCode") == CODE,
            f"Migration must demonstrate published source code {BASELINE_CODE} to code {CODE}")
    require(provenance.get("baselineProductionAndTestSourcesUnmodified") is True,
            "Migration must use the unmodified published baseline sources")
    checkpoint = read_json(migration / "baseline-checkpoint.json")
    observations = read_json(migration / "observations.json")
    require(checkpoint.get("oldVersionCode") == BASELINE_CODE and checkpoint.get("oldVersionName") == BASELINE_VERSION,
            "The pinned baseline did not seed the migration")
    preflight = read_json(migration / "baseline-preflight-observations.json")
    require(preflight.get("installedVersionCode") == BASELINE_CODE
            and marker_values(preflight, "published-source preflight") == checkpoint.get("marker"),
            "Fresh-process readback must match the published-source checkpoint")
    require(provenance.get("networkApkSha256") == preserved["app-debug.apk"]
            and hashlib.sha256((migration / "network-apk-metadata.json").read_bytes()).hexdigest()
            == preserved["output-metadata.json"], "Migration did not use the original candidate APK and metadata")
    require(marker_values(observations, "actual-source migration") == checkpoint.get("marker"),
            "Migration markers do not match the baseline checkpoint")
    require(observations.get("beforeVersionCode") == BASELINE_CODE and observations.get("afterVersionCode") == CODE
            and observations.get("afterVersionName") == VERSION and observations.get("networkMode") == "SYSTEM"
            and observations.get("restoredTabCount") == 8, f"Migration observations do not demonstrate v{VERSION} restoration")


def validate_evidence(evidence, source_sha, source_root):
    # Release always requires all four phases from the canonical emulator.
    device = validate_device(evidence, source_sha, "canonical")
    preserved = candidate_hashes(evidence)
    require(preserved == read_json(evidence / "restored-candidate-inputs.json"),
            "The original candidate app/test/metadata inputs were not restored exactly")
    ordinary, actual, localization = validate_full(evidence, source_root)
    validate_same_source(evidence)
    validate_migration(evidence, source_sha, preserved)
    profiles = validate_profiles(evidence, actual, source_sha, source_root)
    gaming = validate_gaming(evidence, actual, lane="canonical")
    adaptive = validate_adaptive(evidence, actual, lane="canonical")
    return {"fullSuite": ordinary, "requiredNetworkScenarios": sorted(NETWORK_CASES.values()),
            "canonicalDevice": {key: device[key] for key in ("androidApi", "abi", "systemImagePackage", "systemImageRevision", "systemImageMetadataSha256")},
            "independentProfiles": profiles,
            "gamingControls": gaming, "adaptiveControls": adaptive,
            "localization": localization,
            "sameSourceUpgrade": f"passed_code_{CODE}_to_{NEXT_CODE}",
            "actualSourceMigration": f"passed_code_{BASELINE_CODE}_to_{CODE}",
            "baselineSource": BASELINE_SOURCE,
            "scope": "Exact-source debug instrumentation; production signer/install-r has a separate release gate"}


def require_endurance(channel, run):
    require(channel == "stable" and (VERSION, CODE) == ("0.5.3", 29)
            and run.get("event") == "push" and run.get("head_branch") == "main"
            and (run.get("head_commit") or {}).get("message", "").startswith(f"[publish-stable-v{VERSION}] "),
            "Stable publication requires the designated v0.5.3/code 29 main push")
    return release_workload(channel)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", choices=("stable",), default="stable")
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--source-sha", required=True)
    parser.add_argument("--run-attempt", type=int)
    parser.add_argument("--download-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    require(re.fullmatch(r"[1-9][0-9]*", args.run_id), "Invalid CI run ID")
    require(re.fullmatch(r"[0-9a-f]{40}", args.source_sha), "Invalid release source commit")
    require(not args.download_dir.exists(), "Evidence download directory must be fresh")
    source_root = Path(__file__).resolve().parent.parent
    checked_out = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True, cwd=source_root).strip()
    require(checked_out == args.source_sha, "Evidence verifier must run from the exact release source")
    run = api(f"actions/runs/{args.run_id}")
    require(run["id"] == int(args.run_id) and (args.run_attempt is None or run["run_attempt"] == args.run_attempt),
            "Run or attempt changed after the release trigger")
    require(run["event"] in ("push", "workflow_dispatch") and run["head_branch"] == "main", "Wrong main CI run")
    verify_run(run, "ci", args.source_sha, run["event"])
    endurance = require_endurance(args.channel, run)
    evidence = main_evidence = Evidence(run)
    receipt = evidence.for_job("evidence").receipt(args.download_dir / "main")
    require(receipt["commit"] == args.source_sha and receipt["tree"] == git("rev-parse", "HEAD^{tree}")
            and receipt["workflow"] == "ci", "Wrong main receipt")
    tested = args.source_sha
    if receipt["mode"] == "reuse":
        require(run["event"] == "push" and receipt["before"] == git("rev-parse", "HEAD^1"),
                "Only merged main pushes may reuse PR results")
        from merge_evidence import environment
        evidence, tested = verify_pr("ci", args.source_sha, receipt["tree"], receipt["before"],
                                     environment("ci"), args.download_dir / "pr")
        require(receipt["origin"] == [evidence.run["id"], evidence.attempt, tested], "Source attempt changed")
    else:
        require(receipt["mode"] == "test", "No full test run")
    base = receipt.get("baseChannel", endurance)
    supplement = (base, endurance) == ("preview", "stable") and (8, 120) in workloads(endurance)
    require(base == endurance or (supplement and receipt["mode"] == "reuse"), "Wrong base channel")
    result = validate_run(evidence, tested, args.download_dir, base, args.channel)
    if supplement:
        from cloud_evidence import hashes, validate_report
        name = "cloud-endurance-120"
        producer = main_evidence.for_job(name)
        producer.require_jobs([name], check_image=True)
        folder = args.download_dir / "production"
        item = producer.download("cloud-streams-8-120", folder)
        raw = folder / "streams-8-120.json"
        report = validate_report(read_json(raw), 8, 120, args.source_sha, hashes(source_root))
        from merge_evidence import digest
        report.update(reportSha256=digest(raw))
        result["cloudPlay"].append(report)
        result["productionSupplement"] = dict(run=run["id"], attempt=producer.attempt,
                                                artifact=item["id"], digest=item["digest"])
    require_release_measurements(result)
    if receipt["mode"] == "reuse":
        require(receipt["artifacts"] == evidence.downloaded, "CI evidence changed after reuse")
    result.update(source=args.source_sha, mainRunId=run["id"], mainRunAttempt=run["run_attempt"], decision=receipt)
    result["desktop"] = stage_release(main_evidence, args.source_sha, args.output.parent)
    with ZipFile(args.output.parent / WEB_ARCHIVE) as web:
        worker = web.read("sw.js").decode("utf-8")
        match = re.findall(r"^const SHELL = (\{.*\});$", worker, re.M)
        require(len(match) == 1, "Missing or ambiguous Web configuration")
        channels = json.loads(match[0])["channels"]
        require(channels["releaseChannel"] == args.channel and channels["version"] == VERSION,
                "Web archive has the wrong release channel or version")
    result["container"] = stage_image(main_evidence, args.source_sha, args.output.parent)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


def validate_run(evidence, tested, root, endurance, channel):
    from android_shards import verify_bundle, verify_inputs, compare, reparse
    from android_versions import GROUPS, UPGRADES
    run, attempt = evidence.run, evidence.attempt
    source_root = Path.cwd()
    tree = git("rev-parse", "HEAD^{tree}")

    def job(name):
        origin = evidence.for_job(name)
        origin.require_jobs([name], check_image=run["event"] == "pull_request")
        return origin

    aggregate = job("verify-complete-evidence")
    aggregate.download("ci-verification", root / "verified")
    verification = read_json(root / "verified" / "verified.json")
    recorded = verification.get("channel")
    if endurance == "promote":
        require(recorded == "stable" or (recorded == "preview" and (8, 120) in workloads("stable")),
                "Missing required endurance in PR")
        endurance = recorded
    require(recorded == endurance, "Qualification channel mismatch")
    build = job("build")
    build.require_steps("build", ["Prepare immutable device inputs", "Upload device inputs"])
    item = build.download("android-inputs", root / "inputs")
    bundle = verify_bundle(root / "inputs", item, tested, tree, run["id"], build.attempt)
    import shutil
    shutil.rmtree(root / "inputs")
    fetch_checks(job, root / "build", source_root)
    artifact = job("device-tests").download("android-device-test-evidence", root / "canonical")
    roots = [path.parent for path in (root / "canonical").rglob("android-tests.json")]
    require(len(roots) == 1, "Full controlled-suite artifact is absent or ambiguous (migration-only is insufficient)")
    result = validate_evidence(roots[0], tested, source_root)
    verify_inputs(roots[0], "canonical", bundle)
    reparse(roots[0])
    older = job("device-tests-api35-regression")
    regression_artifact = older.download("android-api35-regression-evidence", root / "api35")
    regression_roots = [path.parent for path in (root / "api35").rglob("regression.json")]
    require(len(regression_roots) == 1, "API35 regression artifact is absent or ambiguous")
    verify_inputs(regression_roots[0], "api35-regression", bundle)
    reparse(regression_roots[0])
    result["api35Regression"] = validate_api35_regression(regression_roots[0], tested, source_root)
    result["api35Regression"].update(artifactId=regression_artifact["id"], artifactDigest=regression_artifact.get("digest"))
    if channel == "stable":
        require("shadowComparison" in verification, "Stable release requires the canonical and isolated API 37 comparison")
    if "shadowComparison" in verification:
        lanes = {}
        for lane in (*GROUPS, *UPGRADES):
            directory = root / "shards" / lane
            job("device-api37-" + lane).download("shadow-" + lane, directory)
            paths = list(directory.rglob("device-run.json"))
            require(len(paths) == 1, "Missing or ambiguous raw device lane")
            lanes[lane] = paths[0].parent
        require(compare(tested, lanes, roots[0], bundle) == verification["shadowComparison"],
                "Qualification no longer matches raw evidence")
    from impact import CLOUD_PLAY
    for shard in CLOUD_PLAY:
        job(shard)
    for count, minutes in workloads(endurance):
        name = f"cloud-streams-{count}-{minutes}"
        job(f"cloud-endurance-{minutes}" if minutes else f"cloud-smoke-{count}").download(name, root / "cloud" / name)
    result["cloudPlay"] = validate_cloud(root / "cloud", tested, source_root, endurance)
    host = job("cloud-host")
    host.require_steps("cloud-host", ["Public Gateway, owner recovery and impaired network",
                                      "Verify relay-only video on loopback", "Build and restart the container host",
                                      "Check Cloud Host evidence"])
    host.download("cloud-host", root / "cloud-host")
    result["cloudHost"] = validate_cloud_host(root / "cloud-host", tested)
    actual = {k: v for k, v in evidence.downloaded.items() if not k.startswith(("source-", "ci-verification-"))}
    require(verification.get("artifacts") == actual, "Aggregate artifact identity changed")
    result["releaseChannel"] = channel
    result["baseChannel"] = recorded
    result["cloudEndurance"] = "verified" if endurance != "smoke" else "not_run"
    require(verification.get("source") == tested and verification.get("tree") == tree
            and verification.get("runId") == int(run['id']) and verification.get("attempt") == aggregate.attempt
            and verification.get("cloudPlay") == result["cloudPlay"]
            and verification.get("cloudHost") == result["cloudHost"]
            and verification.get("fullSuite") == result["fullSuite"]
            and verification.get("api35Regression") == result["api35Regression"]["summary"],
            "Release evidence differs from the independently verified CI run")
    result["tree"] = tree
    result["artifacts"] = dict(evidence.downloaded)
    result["jobs"] = [{key: job.get(key) for key in ("name", "id", "run_attempt", "started_at", "completed_at", "conclusion")}
                      for job in evidence.jobs]
    result.update(status="verified", testedSource=tested, runId=run["id"], runUrl=run["html_url"],
                  runAttempt=attempt, artifactId=artifact["id"], artifactDigest=artifact["digest"])
    return result


if __name__ == "__main__":
    main()
