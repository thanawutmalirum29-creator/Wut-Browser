"""Validate owned gaming-control UI and Adaptive evidence against mandatory JUnit cases.

These checks consume instrumentation output; they do not manufacture a device result.
The calling lane/release gate owns exact source, APK and complete JUnit inventory checks.
"""
import hashlib
import json
import math
import re
import struct
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from android_versions import SEQUENCE, SHARDS


PACKAGE = "dev.wut.browser"
FIXTURE = "https://appassets.androidplatform.net/test/index.html"
GAMING_CASES = {
    "fullscreenPickerRepeatsUntilRememberedAndSurvivesActivityRecreation": "fullscreen_choice",
    "resourceWarningCancellationAndAcceptanceUseTheVisibleControls": "resource_warning",
    "popupReturnControlAndExternalSignInExplanationPreserveTheOpener": "popup_return",
}
ADAPTIVE_CASES = {
    "fullscreenWithTabsSwitchesLiveDocumentsAndPlainModeHidesControls": "fullscreen_modes",
    "unopenedMetadataDoesNotAllocateAndAFullBudgetPreservesGameDocuments": "lazy_admission",
    "adaptiveSettingsAndGameFlagsSurviveEncryptedSaveAndActivityRecreation": "adaptive_settings_persistence",
}
CAPTURES = {
    "fullscreen_choice": ("picker-cancel", "unremembered-tabs", "picker-remember", "remembered-after-recreate"),
    "resource_warning": ("warning-cancel", "warning-accept", "warning-accepted"),
    "popup_return": ("popup-before-gesture", "popup-return-banner", "popup-returned", "external-explanation"),
}
SYSTEM_PHASES = {
    "gaming": ("gaming-unremembered-tabs", "gaming-remembered-plain", "gaming-remembered-entry", "gaming-restored-entry"),
    "adaptive": ("adaptive-with-tabs", "adaptive-plain"),
}
SYSTEM_PACKAGES = ("android", "com.android.systemui")
SYSTEM_TITLE = "Viewing full screen"
SYSTEM_DESCRIPTION = "To exit, swipe down from the top of your screen"
SYSTEM_READ_COMMAND = "settings --user current get secure immersive_mode_confirmations"
EXPLANATION = (
    "Open the game in your browser, then tap Google there and continue playing in that window. "
    "Close it to return to the original tab. Browser sign-in stays separate from Wut profiles. "
    "Your browser uses its own network settings; Wut's proxy setting does not apply there. "
    "To play inside Wut, use another sign-in method supported by the game."
)
# Ordered purposes bind each physical input to this source's control flow. The switch
# has no text of its own; its actual checked state and the captured switch are checked.
ACTIONS = {
    "fullscreen_choice": (
        ("tap", "enter fullscreen for first choice", "Gaming mode"),
        ("tap", "cancel fullscreen choice", "Cancel"),
        ("tap", "enter fullscreen for unremembered choice", "Gaming mode"),
        ("tap", "choose fullscreen with tabs without remembering", "Full screen with tabs"),
        ("tap", "exit unremembered fullscreen", "Exit full screen"),
        ("tap", "enter fullscreen and ask again", "Gaming mode"),
        ("tap", "remember this fullscreen choice", None),
        ("tap", "choose and remember plain fullscreen", "Full screen"),
        ("tap", "exit remembered plain fullscreen", "W"),
        ("tap", "enter using remembered choice", "Gaming mode"),
        ("tap", "leave fullscreen before Activity recreation", "W"),
        ("tap", "enter remembered mode after Activity recreation", "Gaming mode"),
        ("pressBack", "leave wrapper fullscreen", None),
    ),
    "resource_warning": (
        ("tap", "request the deferred tab through the tab strip", "Controls B"),
        ("tap", "decline the resource risk", "Cancel"),
        ("tap", "request the same deferred tab again", "Controls B"),
        ("tap", "accept this resource risk", "Accept risk and open"),
    ),
    "popup_return": (
        ("tap", "open a popup with a real user gesture", "Open owned popup"),
        ("tap", "return through the native popup banner", "Back to site"),
        ("tap", "open the native menu", "Menu"),
        ("tap", "request the external sign-in explanation", "Open game for Google sign-in"),
        ("tap", "cancel external browser navigation", "Back to game"),
    ),
}


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def read(path):
    require(path.is_file() and not path.is_symlink(), f"Missing required gaming evidence: {path}")
    try:
        result = json.loads(path.read_text())
    except (ValueError, OSError) as error:
        raise SystemExit(f"Invalid gaming evidence JSON: {path}: {error}") from error
    require(isinstance(result, dict), f"Gaming evidence must be an object: {path}")
    return result


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def positive_integer(value):
    return type(value) is int and value > 0


def passed(row, label):
    require(isinstance(row, dict) and row.get("status") == "passed"
            and positive_integer(row.get("timestampEpochMs")), f"Missing actual passed result: {label}")
    require(not any(key in row for key in ("failure", "cleanupFailure", "failureCaptureError")),
            f"Passed evidence contains a failure: {label}")


def flags(row, names, label):
    require(all(row.get(name) is True for name in names), f"Missing required observation: {label}: {', '.join(names)}")


def context(evidence, lane):
    metrics = read(evidence / "device-test-evidence.json")
    require(type(metrics.get("sdk")) is int and metrics["sdk"] in (35, 37)
            and nonempty(metrics.get("device"))
            and isinstance(metrics.get("webViewVersion"), str)
            and re.fullmatch(r"\d+\.\d+\.\d+\.\d+", metrics["webViewVersion"]),
            "Gaming/Adaptive evidence lacks the actual supported-lane API, device or WebView provider version")
    preserved = evidence / "main-suite-metrics.json"
    if preserved.is_file():
        require(read(preserved) == metrics, "Gaming/Adaptive input differs from the preserved full-suite metrics")
    # Bind the evidence to the caller's lane. A shadow full suite is only one
    # phase and cannot stand in for the four-phase canonical release run.
    require(lane in ("canonical", "full-suite", "controls", "api35-regression"), "Unexpected Gaming/Adaptive lane")
    regression = lane == "api35-regression"
    filename = "regression.json" if regression else "device-run.json"
    other = "device-run.json" if regression else "regression.json"
    require(not (evidence / other).exists(), "Ambiguous Gaming/Adaptive host provenance")
    host = read(evidence / filename)
    require(host.get("androidApi") == metrics["sdk"] == (35 if regression else 37) and host.get("lane") == lane,
            f"Gaming/Adaptive evidence does not match the expected {lane} lane in {filename}")
    if not regression:
        sequence = SEQUENCE if lane == "canonical" else [SHARDS[lane]]
        require(host.get("sequence") == sequence, f"Incorrect phase sequence for {lane}")
    return metrics, {key: metrics[key] for key in ("sdk", "device", "webViewVersion")}


def require_methods(actual, klass, methods):
    for method in methods:
        require(actual.get((f"{PACKAGE}.{klass}", method)) is True,
                f"Required gaming/Adaptive method did not actually pass (no skips): {klass}.{method}")


def parse_engine_provider(value, label):
    """BrowserEngine records packageName + one space + versionName, not versionName alone."""
    match = re.fullmatch(r"([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+) ([0-9]+(?:\.[0-9]+){3})",
                         value) if isinstance(value, str) else None
    require(match is not None, f"Malformed actual engine WebView provider: {label}")
    return {"raw": value, "package": match[1], "version": match[2]}


def gaming_provider(rows, expected_version):
    observed = None
    for label, row in rows.items():
        require(isinstance(row, dict), f"Invalid gaming case: {label}")
        current = parse_engine_provider(row.get("webViewVersion"), label)
        require(current["version"] == expected_version,
                f"Case WebView numeric version differs from the actual suite: {label}")
        if observed is None:
            observed = current
        require(current == observed, "Gaming cases report different native WebView providers")
    require(observed is not None, "Gaming provider observations are missing")
    return observed


def host_provider(evidence, observed):
    path = evidence / "webview-provider.txt"
    if not path.exists():
        return {"status": "not_present"}
    require(path.is_file() and not path.is_symlink(), "Invalid host WebView provider evidence path")
    matches = re.findall(r"^\s*Current WebView package \(name, version\): \(([^,\s]+), ([^)\s]+)\)\s*$",
                         path.read_text(), re.MULTILINE)
    require(len(matches) == 1, "Host dumpsys must identify exactly one current WebView package/version")
    current = parse_engine_provider(" ".join(matches[0]), "host dumpsys")
    require(current == observed, "Gaming provider package/version differs from the actual host WebView provider")
    return {"status": "matched", "path": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def xml_bounds(node):
    match = re.fullmatch(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", node.get("bounds", ""))
    if match is None:
        return None
    left, top, right, bottom = map(int, match.groups())
    return (left, top, right, bottom) if right > left and bottom > top else None


def nodes(root):
    return [node for node in root.iter("node") if node.get("package") == PACKAGE and xml_bounds(node)]


def has_label(root, label, *, contains=False, enabled=True):
    for node in nodes(root):
        if enabled and node.get("enabled") != "true":
            continue
        for value in (node.get("text", ""), node.get("content-desc", "")):
            if (label in value) if contains else (label == value):
                return True
    return False


def labels(root, required, description):
    require(all(has_label(root, label) for label in required), f"Missing actual rendered labels: {description}")


def capture_pair(evidence, relative, expected, description, *, require_app=True):
    """Use only fixed collector paths; manifest values cannot select arbitrary files."""
    require(expected == {"hierarchy": f"files/{relative}.xml", "screenshot": f"files/{relative}.png"},
            f"Wrong capture provenance: {description}")
    if relative.startswith(("gaming-controls/", "system-fullscreen-notices/")):
        host = relative
    else:
        require(relative.startswith("adaptive-fullscreen-"), f"Unknown capture family: {description}")
        host = "adaptive-fullscreen/" + relative.removeprefix("adaptive-fullscreen-")
    xml = evidence / (host + ".xml")
    png = evidence / (host + ".png")
    require(xml.is_file() and png.is_file() and not xml.is_symlink() and not png.is_symlink(),
            f"Missing XML/PNG pair: {description}")
    try:
        root = ET.parse(xml).getroot()
    except (ET.ParseError, OSError) as error:
        raise SystemExit(f"Invalid UI hierarchy: {description}: {error}") from error
    require(root.tag == "hierarchy" and (nodes(root) if require_app else list(root.iter("node"))),
            f"Capture contains no required actual hierarchy: {description}")
    data = png.read_bytes()
    require(len(data) >= 33 and data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR",
            f"Invalid screenshot: {description}")
    width, height = struct.unpack(">II", data[16:24])
    require(width > 0 and height > 0 and b"IEND" in data[-16:], f"Incomplete screenshot: {description}")
    return root, {str(path.relative_to(evidence)): hashlib.sha256(path.read_bytes()).hexdigest() for path in (xml, png)}


def exact_capture_files(folder, stems):
    require(folder.is_dir() and not folder.is_symlink(), f"Missing capture directory: {folder}")
    expected = {stem + extension for stem in stems for extension in (".xml", ".png")}
    observed = {str(path.relative_to(folder)) for path in folder.rglob("*") if path.suffix in (".xml", ".png")}
    require(observed == expected, f"Capture set differs from the required source contract: {folder}")


def system_notice_record(row, phase):
    """Check a one-shot OS acknowledgement separately from the application's exact actions."""
    require(isinstance(row, dict) and row.get("status") == "passed" and row.get("phase") == phase
            and not any(key in row for key in ("failure", "cleanupFailure")),
            f"Missing passed Android tutorial observation: {phase}")
    require(row.get("settingReadCommand") == SYSTEM_READ_COMMAND
            and row.get("settingBefore") in ("", "null", "confirmed") and row.get("settingAfter") == "confirmed"
            and type(row.get("settingReadCount")) is int and row["settingReadCount"] >= 2
            and row.get("settingWritePerformed") is False and row.get("actionsReplayed") is False,
            f"Android tutorial confirmation was not a read-only, confirmed observation: {phase}")
    flags(row, ("noticeAbsentAfter", "settingConfirmedBeforeAppAssertions"), phase)
    require(row.get("uiAutomatorIdleTimeoutMs") == 1000 and row.get("waitTimeoutMs") == 15000
            and row.get("pollIntervalMs") == 100 and row.get("waitScope") == "starting_new_observation_attempts"
            and type(row.get("elapsedMs")) is int and row["elapsedMs"] >= 0,
            f"Android tutorial observation bounds changed: {phase}")
    readbacks = row.get("settingReadbacks")
    require(row.get("confirmationSemantics") == "only_exact_confirmed_is_confirmed"
            and isinstance(readbacks, list) and len(readbacks) == row["settingReadCount"],
            f"Missing raw Android tutorial setting observations: {phase}")
    previous_elapsed = 0
    for index, readback in enumerate(readbacks, start=1):
        require(isinstance(readback, dict) and readback.get("read") == index
                and isinstance(readback.get("rawOutput"), str)
                and len(readback["rawOutput"]) <= 256
                and re.fullmatch(r"(?:null|confirmed)?(?:\r?\n)?", readback["rawOutput"]) is not None
                and readback.get("normalizedValue") == readback["rawOutput"].removesuffix("\n").removesuffix("\r")
                and readback.get("confirmed") is (readback["normalizedValue"] == "confirmed")
                and type(readback.get("elapsedMs")) is int
                and previous_elapsed <= readback["elapsedMs"] <= row["elapsedMs"],
                f"Inconsistent raw Android tutorial setting readback: {phase}/{index}")
        previous_elapsed = readback["elapsedMs"]
    require(readbacks[0]["normalizedValue"] == row["settingBefore"]
            and readbacks[-1]["normalizedValue"] == row["settingAfter"],
            f"Android tutorial endpoints differ from the actual raw reads: {phase}")
    retries = row.get("observerRetries")
    require(isinstance(retries, list), f"Missing Android tutorial observation retries: {phase}")
    for item in retries:
        require(isinstance(item, dict) and type(item.get("staleObservation")) is int
                and 1 <= item["staleObservation"] < 5
                and type(item.get("elapsedSinceFirstStaleMs")) is int
                and 0 <= item["elapsedSinceFirstStaleMs"] < 5000,
                f"Android tutorial retried observations outside the successful contract: {phase}")
    recorded, captured = row.get("actions"), row.get("captures")
    require(isinstance(recorded, list) and len(recorded) <= 1 and isinstance(captured, dict),
            f"Android tutorial input was repeated or unrecorded: {phase}")
    if not recorded:
        require(row.get("outcome") == "already_confirmed" and row["settingBefore"] == "confirmed" and captured == {},
                f"An unconfirmed tutorial cannot be skipped merely because Wut was initially visible: {phase}")
        return None
    action = recorded[0]
    require(row.get("outcome") == "acknowledged" and row["settingBefore"] in ("", "null")
            and set(captured) == {"before", "after"} and isinstance(action, dict),
            f"Missing conditional before/after tutorial evidence: {phase}")
    package = action.get("packageName")
    require(package in SYSTEM_PACKAGES and action.get("titleResourceId") == f"{package}:id/immersive_cling_title"
            and action.get("descriptionResourceId") == f"{package}:id/immersive_cling_description"
            and action.get("buttonResourceId") == f"{package}:id/ok"
            and action.get("title") == SYSTEM_TITLE and action.get("description") == SYSTEM_DESCRIPTION
            and action.get("label") == "Got it" and action.get("className") == "android.widget.Button",
            f"Tutorial action was not scoped to either actually observed Android OS panel: {phase}")
    bounds = action.get("bounds")
    require(isinstance(bounds, list) and len(bounds) == 4 and all(type(value) is int for value in bounds)
            and bounds[0] >= 0 and bounds[1] >= 0 and bounds[2] > bounds[0] and bounds[3] > bounds[1]
            and action.get("action") == "tap" and action.get("purpose") == "acknowledge observed Android fullscreen education"
            and action.get("enabled") is True and action.get("clickable") is True
            and action.get("delivered") is True and action.get("replayed") is False,
            f"Tutorial input did not use a single enabled visible OS button: {phase}")
    return action


def system_fullscreen_notices(evidence, rows, family):
    phases = SYSTEM_PHASES[family]
    require(isinstance(rows, list) and len(rows) == len(phases),
            f"Every fullscreen entry requires an Android tutorial observation: {family}")
    digests, stems, count = {}, [], 0
    for index, (phase, row) in enumerate(zip(phases, rows)):
        action = system_notice_record(row, phase)
        if index:
            require(row["settingBefore"] == "confirmed", "Fullscreen education cannot be reset or acknowledged repeatedly")
        if action is None:
            continue
        count += 1
        roots = {}
        for state in ("before", "after"):
            stem = f"{phase}-{state}"
            roots[state], hashes = capture_pair(evidence, f"system-fullscreen-notices/{stem}",
                row["captures"][state], f"Android tutorial/{stem}", require_app=state == "after")
            digests.update(hashes)
            stems.append(stem)
        before = roots["before"]
        package = action["packageName"]
        parents = {child: parent for parent in before.iter() for child in parent}
        def exact(resource, text):
            matches = [node for node in before.iter("node") if node.get("package") == package
                       and node.get("resource-id") == resource and node.get("text") == text and xml_bounds(node)]
            require(len(matches) == 1, f"Missing unique observed OS tutorial node: {phase}: {resource}")
            return matches[0]
        title = exact(action["titleResourceId"], SYSTEM_TITLE)
        description = exact(action["descriptionResourceId"], SYSTEM_DESCRIPTION)
        button = exact(action["buttonResourceId"], "Got it")
        require(parents.get(title) is not None and parents.get(title) is parents.get(description)
                and parents.get(title) is parents.get(button) and button.get("enabled") == button.get("clickable") == "true"
                and button.get("class") == "android.widget.Button",
                f"Acknowledgement was not the real button in the same observed Android tutorial: {phase}")
        left, top, right, bottom = xml_bounds(button)
        x = (action["bounds"][0] + action["bounds"][2]) // 2
        y = (action["bounds"][1] + action["bounds"][3]) // 2
        require(left <= x < right and top <= y < bottom, f"OS acknowledgement tap is outside its captured button: {phase}")
        require(not any(node.get("package") in SYSTEM_PACKAGES and node.get("resource-id") in (
            f'{node.get("package")}:id/immersive_cling_title', f'{node.get("package")}:id/immersive_cling_description')
            for node in roots["after"].iter("node")), f"Android fullscreen tutorial remains after acknowledgement: {phase}")
    require(count <= 1, f"Repeated physical acknowledgement of Android fullscreen education: {family}")
    folder = evidence / "system-fullscreen-notices"
    if folder.exists():
        require(folder.is_dir() and not folder.is_symlink(), "Invalid Android tutorial capture directory")
        all_phases = tuple(phase for group in SYSTEM_PHASES.values() for phase in group)
        observed = {str(path.relative_to(folder)) for path in folder.rglob("*") if path.suffix in (".xml", ".png")}
        require(all(name in {f"{phase}-{state}{ext}" for phase in all_phases for state in ("before", "after")
                             for ext in (".xml", ".png")} for name in observed), "Unexpected Android tutorial capture path")
        owned = {name for name in observed if any(name.startswith(phase + "-") for phase in phases)}
        require(owned == {stem + ext for stem in stems for ext in (".xml", ".png")},
                f"Android tutorial capture files disagree with its actual acknowledgements: {family}")
    else:
        require(not stems, f"Missing observed Android tutorial captures: {family}")
    return {"status": "passed", "phases": list(phases), "systemPhysicalActions": count,
            "settingWritePerformed": False, "capturePairs": len(stems), "captureSha256": digests,
            "scope": "Android fullscreen education only; Wut control actions and assertions are checked separately"}


def observation(value, *, url, label, opener=None):
    require(isinstance(value, dict) and nonempty(value.get("tabId"))
            and nonempty(value.get("documentId")) and type(value.get("viewIdentity")) is int
            and value.get("profileId") == value.get("nativeProfileName") == "Default"
            and value.get("nativeProfileObserved") is True and value.get("url") == url
            and "openerTabId" in value and value["openerTabId"] == opener,
            f"Missing actual tab/document/native-profile observation: {label}")
    return value


def unchanged(before, after, label, *, document=True):
    keys = ("tabId", "profileId", "nativeProfileName", "nativeProfileObserved", "url", "openerTabId")
    if document:
        keys += ("viewIdentity", "documentId")
    require(all(before[key] == after[key] for key in keys), f"Tab, profile or document changed: {label}")


def actions(row, key):
    recorded = row.get("actions")
    require(isinstance(recorded, list) and len(recorded) == len(ACTIONS[key]), f"Missing or repeated UI actions: {key}")
    for item, (kind, purpose, label) in zip(recorded, ACTIONS[key]):
        require(isinstance(item, dict) and item.get("action") == kind and item.get("purpose") == purpose
                and item.get("replayed") is False, f"Unexpected/replayed action: {key}: {purpose}")
        if kind == "pressBack":
            require(set(item) == {"action", "purpose", "replayed"}, "Unexpected fullscreen Back action data")
            continue
        bounds = item.get("bounds")
        require(isinstance(bounds, list) and len(bounds) == 4 and all(type(value) is int for value in bounds)
                and bounds[0] >= 0 and bounds[1] >= 0 and bounds[2] > bounds[0] and bounds[3] > bounds[1]
                and item.get("enabled") is True and item.get("clickable") is True
                and nonempty(item.get("className")) and type(item.get("checked")) is bool,
                f"Action was not bound to an enabled actual control: {key}: {purpose}")
        if label is not None:
            value = item.get("label")
            require(isinstance(value, str) and (value.casefold() == label.casefold() if purpose == "cancel external browser navigation" else value == label),
                    f"Action label differs from the intended control: {key}: {purpose}")
        else:
            require(item["checked"] is False, "Remember must be switched on from its unchecked state")
    policy = row.get("observerRetryPolicy", {})
    require(policy == {"maxStaleObservations": 5, "retryWindowMs": 5000,
                       "retryWindowStartsAt": "first_stale_observation", "retryWindowAppliesTo": "starting_new_attempts",
                       "retriedActions": False} and row.get("uiAutomatorIdleTimeoutMs") == 1000,
            f"UI observation retry policy changed: {key}")
    retries = row.get("observerRetries")
    require(isinstance(retries, list), f"Missing UI observer retry record: {key}")
    for item in retries:
        require(isinstance(item, dict) and nonempty(item.get("description"))
                and type(item.get("staleObservation")) is int and 1 <= item["staleObservation"] < 5
                and type(item.get("elapsedSinceFirstStaleMs")) is int and 0 <= item["elapsedSinceFirstStaleMs"] < 5000,
                f"Stale observation exceeded the successful source contract: {key}")
    return len(recorded)


def validate_fullscreen(row, roots):
    before = observation(row.get("before"), url=FIXTURE, label="fullscreen before")
    same = observation(row.get("beforeRecreation"), url=FIXTURE, label="fullscreen before recreation")
    restored = observation(row.get("afterRecreation"), url=FIXTURE, label="fullscreen restored")
    unchanged(before, same, "fullscreen entries/exits")
    unchanged(before, restored, "fullscreen metadata recreation", document=False)
    require(row.get("pickerEntriesObserved") == 3 and row.get("unrememberedMode") == "WITH_TABS"
            and row.get("unrememberedPreference") == "ASK"
            and row.get("rememberedMode") == row.get("persistedMode") == row.get("restoredMode") == "PLAIN",
            "Fullscreen choice/persistence evidence is incomplete")
    flags(row, ("cancelledEntryPreservedDocument", "rememberedEntryBypassedPicker", "restoredEntryBypassedPicker",
                "sameViewAndDocumentBeforeRecreation", "backExitedFullscreen"), "fullscreen choice")
    require(row.get("recreationScope") == "The setting and tab metadata are restored; live JavaScript state is only compared within each Activity lifetime",
            "Fullscreen evidence must not claim live heap continuity across Activity recreation")
    for name, checked in (("picker-cancel", "false"), ("picker-remember", "true")):
        root = roots[name]
        labels(root, ("Choose full screen mode", "Full screen", "Full screen with tabs", "Remember my choice", "Cancel"), name)
        switches = [node for node in nodes(root) if node.get("checkable") == "true"]
        require(len(switches) == 1 and switches[0].get("checked") == checked and switches[0].get("enabled") == "true",
                f"The actual remember switch has the wrong state: {name}")
    labels(roots["unremembered-tabs"], ("Controls A", "New tab", "Exit full screen"), "fullscreen with tabs")
    labels(roots["remembered-after-recreate"], ("W",), "restored plain fullscreen")
    require(not has_label(roots["remembered-after-recreate"], "New tab", enabled=False)
            and not has_label(roots["remembered-after-recreate"], "Choose full screen mode", enabled=False),
            "Restored plain mode still exposes the strip or picker")
    return {"status": "passed", "tabId": before["tabId"], "documentPreservedWithinActivity": True,
            "pickerEntries": 3, "persistedMode": "PLAIN", "restoredMode": "PLAIN", "liveStateAcrossRecreationClaimed": False}


def validate_warning(row, roots):
    before = observation(row.get("before"), url=FIXTURE, label="warning before")
    cancelled = observation(row.get("afterCancel"), url=FIXTURE, label="warning after cancellation")
    accepted = observation(row.get("afterAcceptOriginal"), url=FIXTURE, label="warning original after acceptance")
    extra = observation(row.get("acceptedTab"), url=FIXTURE, label="warning accepted tab")
    unchanged(before, cancelled, "warning cancellation")
    unchanged(before, accepted, "warning acceptance preserves protected original")
    require(extra["tabId"] != before["tabId"] and extra["documentId"] != before["documentId"]
            and extra["viewIdentity"] != before["viewIdentity"], "Accepted tab must be a different live view/document")
    require(row.get("requestedResidents") == row.get("acceptedResidentCount") == row.get("renderedPrompts") == 2
            and row.get("recommendedResidents") == 1, "Resource warning counts do not describe the actual two requests")
    flags(row, ("cancelPreservedSelection", "cancelAllocatedNoView", "configuredRecommendationUnchanged",
                "protectedOriginalViewAndDocumentPreserved"), "resource warning")
    require(row.get("scope") == "Actual UI consent with a custom resident recommendation; no simulated or actual OS memory-pressure claim",
            "Resource warning scope must distinguish custom guidance from OS pressure")
    for name in ("warning-cancel", "warning-accept"):
        labels(roots[name], ("Above the recommended limit", "Cancel", "Accept risk and open"), name)
        require(has_label(roots[name], "This will load 2 tabs. The current recommendation is 1.", contains=True)
                and has_label(roots[name], "Android may close tabs or disconnect your game.", contains=True),
                f"Missing rendered resource count or risk: {name}")
    labels(roots["warning-accepted"], ("Controls B",), "accepted tab")
    require(not has_label(roots["warning-accepted"], "Above the recommended limit", enabled=False),
            "Accepted warning remains visible")
    return {"status": "passed", "originalTabId": before["tabId"], "acceptedTabId": extra["tabId"],
            "recommendedResidents": 1, "acceptedResidents": 2, "cancelPreservesDocument": True}


def validate_return(row, roots):
    url = row.get("fixtureUrl", "")
    parsed = urlsplit(url)
    require(parsed.scheme == "https" and parsed.hostname == "127.0.0.1" and parsed.port
            and parsed.path == "/test/profiles/index.html" and not parsed.query and not parsed.fragment
            and not parsed.username and not parsed.password, "Popup controls must use the owned HTTPS loopback fixture")
    origin = f"https://127.0.0.1:{parsed.port}"
    before = observation(row.get("before"), url=url, label="popup opener")
    geometry = row.get("popupButtonGeometry", {})
    dom, native, gesture = geometry.get("dom", {}), geometry.get("native", {}), row.get("popupGesture", {})
    require(geometry.get("visualStateCallbackCompleted") is True
            and dom.get("documentId") == gesture.get("documentId") == before["documentId"]
            and dom.get("url") == gesture.get("url") == url,
            "Owned popup geometry and trusted input must belong to the exact opener document")
    require(dom.get("tagName") == "BUTTON" and dom.get("className") == "HTMLButtonElement" and dom.get("id") == "open-popup"
            and dom.get("text") == "Open owned popup" and dom.get("disabled") is False
            and dom.get("hitTarget") is True and dom.get("visibility") == "visible"
            and dom.get("display") not in (None, "none") and dom.get("pointerEvents") not in (None, "none")
            and type(dom.get("opacity")) in (int, float) and 0 < dom["opacity"] <= 1,
            "Owned popup geometry does not identify the visible enabled hit-tested HTML button")
    rect, viewport, visible = dom.get("rect"), dom.get("viewport"), native.get("visible")
    finite = lambda value: type(value) in (int, float) and math.isfinite(value)
    require(all(isinstance(values, list) and len(values) == 4 and all(finite(value) for value in values)
                for values in (rect, viewport, visible))
            and rect[2] > rect[0] and rect[3] > rect[1] and viewport[2] > 0 and viewport[3] > 0
            and all(type(native.get(key)) is int for key in ("x", "y", "width", "height"))
            and native["width"] > 0 and native["height"] > 0 and nonempty(native.get("className")),
            "Owned popup viewport/native geometry is invalid")
    root_visible, root_location = native.get("rootVisible"), native.get("rootLocationOnScreen")
    require(isinstance(root_visible, list) and len(root_visible) == 4 and all(type(v) is int for v in root_visible)
            and isinstance(root_location, list) and len(root_location) == 2 and all(type(v) is int for v in root_location)
            and visible == [value + root_location[index % 2] for index, value in enumerate(root_visible)],
            "Root-relative clipping was not converted to the physical input screen coordinates")
    scale_x, scale_y = native["width"] / viewport[2], native["height"] / viewport[3]
    require(all(finite(geometry.get(key)) and math.isclose(geometry[key], expected, rel_tol=1e-9)
                for key, expected in (("scaleX", scale_x), ("scaleY", scale_y))),
            "Popup coordinate conversion differs from its current native and CSS viewport sizes")
    expected_bounds = [math.ceil(native["x"] + (rect[0] - viewport[0]) * scale_x),
                       math.ceil(native["y"] + (rect[1] - viewport[1]) * scale_y),
                       math.floor(native["x"] + (rect[2] - viewport[0]) * scale_x),
                       math.floor(native["y"] + (rect[3] - viewport[1]) * scale_y)]
    action = row["actions"][0]
    require(action.get("observer") == "owned_document_layout_and_hit_test"
            and action.get("className") == "HTMLButtonElement" and action.get("bounds") == expected_bounds
            and visible[0] <= expected_bounds[0] < expected_bounds[2] <= visible[2]
            and visible[1] <= expected_bounds[1] < expected_bounds[3] <= visible[3],
            "Physical popup input was not bound to its actual fully visible owned button")
    require(gesture.get("isTrusted") is True and gesture.get("userActivation") is True
            and type(gesture.get("count")) is int and gesture["count"] == 1
            and finite(gesture.get("clientX")) and finite(gesture.get("clientY"))
            and rect[0] <= gesture["clientX"] <= rect[2] and rect[1] <= gesture["clientY"] <= rect[3],
            "The owned popup button did not receive exactly one trusted activated physical input")
    expected_x = (((expected_bounds[0] + expected_bounds[2]) // 2) - native["x"]) / scale_x + viewport[0]
    expected_y = (((expected_bounds[1] + expected_bounds[3]) // 2) - native["y"]) / scale_y + viewport[1]
    require(abs(gesture["clientX"] - expected_x) <= 1 and abs(gesture["clientY"] - expected_y) <= 1,
            "Trusted popup input coordinates do not match the sole recorded native click")
    labels(roots["popup-before-gesture"], ("Owned opener", "Menu"), "owned popup before physical gesture")
    require(any(node.get("class") == "android.webkit.WebView" for node in nodes(roots["popup-before-gesture"])),
            "The pre-gesture capture has no native WebView")
    popup = observation(row.get("popup"), url=url + "?popup=owned", label="popup child", opener=before["tabId"])
    returned = observation(row.get("afterReturn"), url=url, label="native popup return")
    cancelled = observation(row.get("afterExternalCancellation"), url=url, label="external cancellation")
    unchanged(before, returned, "native popup return")
    unchanged(before, cancelled, "external explanation cancellation")
    require(popup["tabId"] != before["tabId"] and popup["documentId"] != before["documentId"]
            and popup["viewIdentity"] != before["viewIdentity"]
            and row.get("popupOpenerId") == before["tabId"] and row.get("popupProfileId") == "Default"
            and row.get("retainedProfileUrlBeforePopup") == row.get("retainedProfileUrl") == url
            and row.get("externalStartUrl") == origin + "/"
            and row.get("nativeReturnControl") == "Back to site", "Popup opener, profile or public return URL changed")
    flags(row, ("returnedToExactOpener", "sameOpenerViewAndDocument", "externalConfirmationCancelled"), "popup native return")
    require(row.get("renderedExplanation") == EXPLANATION and row.get("externalBrowserLaunched") is False
            and str(row.get("externalNegativeLabel", "")).casefold() == "back to game"
            and str(row.get("externalPositiveLabel", "")).casefold() == "open game", "External session explanation/cancellation is incomplete")
    server = row.get("ownedServer", {})
    require(server.get("origin") == origin and positive_integer(server.get("httpsRequests"))
            and server.get("googleRedirectResponses") == 0 and server.get("activeServerSessions") == 0
            and server.get("events") == [], "Native popup UI check must not perform Google redirects or synthetic account operations")
    require(row.get("scope") == "Native popup return and rendered external sign-in explanation/cancellation; no Google request, external browser launch, or account-transfer claim",
            "Popup controls evidence overstates external sign-in coverage")
    labels(roots["popup-return-banner"], ("Back to site", origin), "native popup return banner")
    labels(roots["popup-returned"], ("Owned opener", "Menu"), "returned opener")
    require(not has_label(roots["popup-returned"], "Back to site", enabled=False), "Popup banner remains after return")
    explanation = roots["external-explanation"]
    labels(explanation, ("Sign in with Google",), "external sign-in explanation")
    require(has_label(explanation, EXPLANATION, contains=True), "Separate browser/Wut session explanation is absent from actual UI")
    for resource, label in (("android:id/button2", "back to game"), ("android:id/button1", "open game")):
        matches = [node for node in nodes(explanation) if node.get("resource-id") == resource]
        require(len(matches) == 1 and matches[0].get("text", "").casefold() == label
                and matches[0].get("enabled") == matches[0].get("clickable") == "true",
                f"Wrong actual external-dialog action: {resource}")
    return {"status": "passed", "openerTabId": before["tabId"], "popupTabId": popup["tabId"],
            "sameNativeProfile": "Default", "retainedUrl": url, "externalBrowserLaunched": False,
            "googleNavigationTested": False, "accountTransferClaimed": False,
            "ownedButtonObserver": "owned_document_layout_and_hit_test", "trustedPhysicalPopupClicks": 1}


def validate_gaming(evidence: Path, actual: dict, *, lane: str):
    """Require all three rendered UI cases and eleven exact capture pairs in either CI lane."""
    evidence = Path(evidence)
    require_methods(actual, "GamingControlsDeviceTest", GAMING_CASES)
    require({method for klass, method in actual if klass == f"{PACKAGE}.GamingControlsDeviceTest"} == set(GAMING_CASES),
            "Every GamingControls method needs its reviewed evidence contract")
    _, provider = context(evidence, lane)
    result = read(evidence / "gaming-controls-evidence.json")
    passed(result, "gaming controls")
    require(type(result.get("outputVersion")) is int and result["outputVersion"] == 1
            and result.get("fixtureUrl") == FIXTURE and result.get("externalBrowserLaunched") is False,
            "Gaming controls version, owned fixture or external-launch scope is invalid")
    flags(result, ("originalSessionRestored", "visualReviewRequired"), "gaming controls")
    rows = result.get("cases")
    require(isinstance(rows, dict) and set(rows) == set(CAPTURES), "Gaming controls must contain exactly the three reviewed cases")
    observed_provider = gaming_provider(rows, provider["webViewVersion"])
    exact_capture_files(evidence / "gaming-controls", [f"{key}-{name}" for key, names in CAPTURES.items() for name in names])
    summaries, digests, action_count = {}, {}, 0
    for key, row in rows.items():
        passed(row, key)
        flags(row, ("originalSessionRestored", "finalDurableJournalPreserved", "multiProfileSupported"), key)
        require(row.get("externalBrowserLaunched") is False
                and all(row.get(name) == provider[name] for name in ("sdk", "device")),
                f"Case API/device or external-launch scope differs from the actual suite: {key}")
        require(row["timestampEpochMs"] <= result["timestampEpochMs"], f"Case postdates its final evidence record: {key}")
        if key != "popup_return":
            require(row.get("fixtureUrl") == FIXTURE, f"Wrong bundled fixture: {key}")
        action_count += actions(row, key)
        if key != "fullscreen_choice":
            require(row.get("systemFullscreenNotices") == [], f"Unexpected OS tutorial acknowledgement outside fullscreen: {key}")
        captured = row.get("captures")
        require(isinstance(captured, dict) and set(captured) == set(CAPTURES[key]), f"Missing/extra capture manifests: {key}")
        roots = {}
        for name in CAPTURES[key]:
            roots[name], hashes = capture_pair(evidence, f"gaming-controls/{key}-{name}", captured[name], f"{key}/{name}")
            digests.update(hashes)
        summaries[key] = {"fullscreen_choice": validate_fullscreen, "resource_warning": validate_warning, "popup_return": validate_return}[key](row, roots)
    system = system_fullscreen_notices(evidence, rows["fullscreen_choice"].get("systemFullscreenNotices"), "gaming")
    return {"status": "passed", "outputVersion": 1, **provider, "webViewProvider": observed_provider,
            "hostProviderCheck": host_provider(evidence, observed_provider), "cases": summaries,
            "actualRequiredTests": len(GAMING_CASES), "physicalActions": action_count, "actionReplayObserved": False,
            "physicalActionScope": "Wut controls and one owned HTML popup button", "systemFullscreenNotices": system,
            "capturePairs": 11, "captureSha256": digests, "originalSessionRestored": True,
            "finalDurableJournalPreserved": True, "externalBrowserLaunched": False, "visualReviewRequired": True,
            "evidenceSha256": hashlib.sha256((evidence / "gaming-controls-evidence.json").read_bytes()).hexdigest()}


def validate_adaptive(evidence: Path, actual: dict, *, lane: str):
    """Require rendered fullscreen, repeated admission consent and persisted mode evidence."""
    evidence = Path(evidence)
    require_methods(actual, "AdaptiveDeviceTest", ADAPTIVE_CASES)
    metrics, provider = context(evidence, lane)
    for key in ADAPTIVE_CASES.values():
        passed(metrics.get(key), key)
    fullscreen = metrics["fullscreen_modes"]
    system = system_fullscreen_notices(evidence, fullscreen.get("systemFullscreenNotices"), "adaptive")
    require(fullscreen.get("method") == "fullscreenWithTabsSwitchesLiveDocumentsAndPlainModeHidesControls"
            and fullscreen.get("modesObserved") == ["WITH_TABS", "PLAIN", "FLOATING"]
            and fullscreen.get("multiProfileSupported") is True and fullscreen.get("uiAutomatorIdleTimeoutMs") == 1000,
            "Missing actual three-mode fullscreen observation")
    records = fullscreen.get("records")
    require(isinstance(records, list) and len(records) == 2 and all(isinstance(row, dict) for row in records),
            "Fullscreen must preserve two recorded live documents")
    require(all(nonempty(row.get("tabId")) for row in records) and len({row["tabId"] for row in records}) == 2
            and fullscreen.get("selectedFromStrip") == "adaptive-fixture"
            and fullscreen["selectedFromStrip"] in {row["tabId"] for row in records},
            "Fullscreen strip did not select the recorded original tab")
    first, second = (row["tabId"] for row in records)
    require(fullscreen.get("dragPreservedSelection") is True and first == fullscreen["selectedFromStrip"]
            and fullscreen.get("floatingSelection") == [first, second, first],
            "Missing drag or wraparound evidence for the floating switcher")
    for row in records:
        require(row.get("profileId") == row.get("nativeProfileId") == "Default"
                and nonempty(row.get("documentIdBefore")) and row["documentIdBefore"] == row.get("documentIdAfter")
                and row.get("sameWebView") is True,
                "Fullscreen switching reloaded a document or substituted a profile")
    require(len({row["documentIdBefore"] for row in records}) == 2, "Fullscreen records repeat the same document")
    retries = fullscreen.get("staleObservationRetries")
    require(isinstance(retries, list), "Missing Adaptive fullscreen observer retry record")
    for row in retries:
        require(isinstance(row, dict) and nonempty(row.get("control"))
                and type(row.get("attempt")) is int and 1 <= row["attempt"] < 5,
                "Adaptive fullscreen retry exceeded the successful source contract")
    captured = fullscreen.get("captures")
    require(isinstance(captured, dict) and set(captured) == {"withTabs", "plain", "floating"}, "Missing Adaptive fullscreen capture manifests")
    exact_capture_files(evidence / "adaptive-fullscreen", ("with-tabs", "plain", "floating"))
    roots, digests = {}, {}
    for key, suffix in (("withTabs", "with-tabs"), ("plain", "plain"), ("floating", "floating")):
        roots[key], hashes = capture_pair(evidence, f"adaptive-fullscreen-{suffix}", captured[key], f"Adaptive/{key}")
        digests.update(hashes)
    labels(roots["withTabs"], ("First", "New tab", "Exit full screen"), "Adaptive fullscreen tab strip")
    labels(roots["plain"], ("W",), "Adaptive plain fullscreen")
    require(not has_label(roots["plain"], "New tab", enabled=False), "Adaptive plain fullscreen still exposes a tab strip")
    require(not has_label(roots["plain"], "Next tab", enabled=False), "Plain mode exposes floating switcher")
    switch = [n for n in nodes(roots["floating"]) if n.get("content-desc") == "Next tab"]
    require(len(switch) == 1 and switch[0].get("clickable") == "true" and switch[0].get("enabled") == "true",
            "Missing actionable floating switcher after physical drag")
    lazy = metrics["lazy_admission"]
    profiles = lazy.get("independentMetadataProfiles")
    require(lazy.get("sessionMode") == "independent" and lazy.get("metadataTabs") == 8
            and isinstance(profiles, list) and len(profiles) == 7
            and all(nonempty(value) and value != "Default" for value in profiles) and len(set(profiles)) == 7
            and lazy.get("pendingRegistrationsBeforeLoad") == 0 and lazy.get("residentBeforeExplicitLoad") == 1
            and lazy.get("residentAfterExplicitLoad") == 2 and lazy.get("configuredResidentRecommendation") == 1
            and lazy.get("subsequentRequestedResidents") == 3, "Lazy admission counts or independent mappings are incomplete")
    flags(lazy, ("warningDeclinedPreservesSelection", "acceptedRequestLoadsExactProfile", "subsequentRequestWarnedAgain",
                 "subsequentRequestDeclinedPreservesBothDocuments", "customResidentCapUnchanged"), "separate consent for each capacity request")
    settings = metrics["adaptive_settings_persistence"]
    require(settings.get("sessionMode") == "independent" and nonempty(settings.get("allocatedProfileId"))
            and settings["allocatedProfileId"] != "Default"
            and settings.get("fullscreenMode") == settings.get("storedFullscreenMode") == settings.get("restoredFullscreenMode") == "WITH_TABS"
            and settings.get("scope") == "Encrypted storage and Activity recreation; separate host script covers process stop and relaunch",
            "Fullscreen setting and independent mapping were not saved and restored with the required scope")
    return {"status": "passed", **provider, "actualRequiredTests": len(ADAPTIVE_CASES),
            "fullscreen": {"status": "passed", "modes": ["WITH_TABS", "PLAIN", "FLOATING"], "liveDocumentsPreserved": 2,
                           "selectedFromStrip": fullscreen["selectedFromStrip"],
                           "systemFullscreenNotices": system},
            "lazyAdmission": {"status": "passed", "independentMetadataProfiles": profiles,
                              "residentBefore": 1, "residentAfterConsent": 2, "nextRequestRequiresNewConsent": True,
                              "documentPreservationProof": "Mandatory JUnit assertions; compact lazy-admission JSON records their outcome"},
            "settingsPersistence": {"status": "passed", "allocatedProfileId": settings["allocatedProfileId"],
                                    "storedMode": "WITH_TABS", "restoredMode": "WITH_TABS", "processRestartTestedHere": False},
            "capturePairs": 2, "captureSha256": digests, "visualReviewRequired": True,
            "evidenceSha256": hashlib.sha256((evidence / "device-test-evidence.json").read_bytes()).hexdigest()}
