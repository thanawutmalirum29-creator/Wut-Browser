"""Require real independent-profile results before an Android release can publish."""
import hashlib
import json
import math
import re
from pathlib import Path
from xml.etree import ElementTree as ET
from urllib.parse import urlsplit


STORES = ("cookie", "local", "indexed", "cache", "serviceWorker")
FIXTURE = "https://appassets.androidplatform.net/test/profiles/index.html"
INDEPENDENT_CASES = {
    "matchedTwoFourEightMatricesRetainAllStoresWorkersAndDocuments": "matched_profile_matrix",
    "syntheticServerLoginAndLogoutRespectIndependentAndExplicitSharedSessions": "synthetic_auth_isolation",
    "userGesturePopupSharesItsOpenerProfileAndKeepsTheRetainedLocation": "popup_profile_sharing",
    "disabledWebViewZoomPreservesTwoPointerGameInput": "zoom_multitouch",
    "renameDuplicateCloseAndReopenPreserveTheExactRetainedProfile": "retained_profile_lifecycle",
    "independentGameDocumentsSurviveCriticalPolicyAndOrdinaryReloadKeepsItsProfile": "independent_game_protection",
}
OPERATION_CASES = {
    "scopedClearCheckpointsCompletionAndCanRepeatAfterActivityRecreation": "scoped_clear_and_recreation",
    "deletingLoadedProfileRetainsNamedIntentAndPreservesOtherNativeProfiles": "loaded_profile_delete",
}
DEFAULT_PROFILE_CASES = {
    ("dev.wut.browser.BrowserDeviceTest", "metadataRestoresAfterActivityRecreationWithSameProfileAndTabSettings"),
    ("dev.wut.browser.AdaptiveDeviceTest", "unopenedMetadataDoesNotAllocateAndAFullBudgetPreservesGameDocuments"),
    ("dev.wut.browser.AdaptiveDeviceTest", "adaptiveSettingsAndGameFlagsSurviveEncryptedSaveAndActivityRecreation"),
}


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def read(path):
    require(path.is_file(), f"Missing required profile evidence: {path}")
    return json.loads(path.read_text())


def disabled_control_matches(hierarchy, observed):
    """Match UiObject2 visible bounds, including clipping by scrollable ancestors."""
    root = ET.parse(hierarchy).getroot()
    parents = {child: parent for parent in root.iter() for child in parent}

    def rect(value):
        match = re.fullmatch(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", value or "")
        if not match:
            return None
        left, top, right, bottom = map(int, match.groups())
        return (left, top, right, bottom) if right > left and bottom > top else None

    expected = rect(observed.get("controlBounds"))
    if expected is None:
        return False
    for node in root.iter("node"):
        if (node.get("class") != observed.get("controlClass") or node.get("enabled") != "false"
                or node.get("clickable") != str(observed.get("controlClickable")).lower()):
            continue
        visible = rect(node.get("bounds"))
        ancestor = parents.get(node)
        while visible is not None and ancestor is not None:
            if ancestor.get("scrollable") == "true":
                clip = rect(ancestor.get("bounds"))
                if clip is None:
                    visible = None
                    break
                visible = (max(visible[0], clip[0]), max(visible[1], clip[1]),
                           min(visible[2], clip[2]), min(visible[3], clip[3]))
                if visible[2] <= visible[0] or visible[3] <= visible[1]:
                    visible = None
            ancestor = parents.get(ancestor)
        if visible == expected:
            return True
    return False


def marked(value, label, expected=None, fixture_url=FIXTURE):
    values = [value.get(key) for key in STORES]
    require(all(isinstance(item, str) and item for item in values) and len(set(values)) == 1,
            f"Five profile markers do not match: {label}")
    if expected is not None:
        require(values[0] == expected, f"Profile marker changed: {label}")
    worker = value.get("worker", {})
    require(all(worker.get(key) is True for key in ("registered", "controlling", "fetchHandled")),
            f"No actual controlling worker response: {label}")
    challenge = worker.get("challenge")
    require(isinstance(challenge, str) and challenge and challenge == worker.get("replyChallenge"),
            f"Unverified worker challenge: {label}")
    require(worker.get("indexedMarker") == worker.get("cacheMarker") == values[0],
            f"Worker storage differs from the profile: {label}")
    scope = fixture_url.rsplit("/", 1)[0] + "/"
    require(worker.get("scope") == scope and worker.get("scriptUrl") == scope + "sw.js",
            f"Worker belongs to another origin or scope: {label}")
    return values[0]


def validate_popup(evidence, row):
    require(row.get("status") == "passed" and row.get("requiredMultiProfileObserved") is True,
            "Popup acceptance must run on an actually capable provider")
    url = row.get("retainedUrlBefore", "")
    parsed = urlsplit(url)
    require(parsed.scheme == "https" and parsed.hostname == "127.0.0.1" and parsed.port
            and parsed.path == "/test/profiles/index.html" and not parsed.query and not parsed.fragment
            and not parsed.username and not parsed.password, "Popup evidence must use the owned HTTPS loopback fixture")
    require(row.get("retainedUrlDuringPopup") == row.get("retainedUrlAfterClose") == url
            and row.get("popupRequestedUrl") == url + "?popup=owned", "Popup overwrote the retained profile location")
    require(isinstance(row.get("openerProfileId"), str) and row["openerProfileId"] not in ("", "Default")
            and row["openerProfileId"] == row.get("popupNativeProfileId")
            and all(isinstance(row.get(key), str) and row[key] for key in ("openerTabId", "popupTabId"))
            and row["openerTabId"] != row["popupTabId"], "Popup did not retain the actual independent opener profile")
    require(all(row.get(key) is True for key in ("realUserGesture", "durableOpenerLink", "popupAuthShared",
                "retainedTitleAndLabelUnchanged", "tabLocalSessionChangesSeparate", "popupClosedOpenerViewAndDocumentRetained")),
            "Popup sharing/lifecycle was not observed")
    popup = row.get("popupReadback", {})
    opener = row.get("openerReadbackAfterClose", {})
    marker = marked(popup, "popup stores", fixture_url=url)
    marked(opener, "opener after popup close", marker, fixture_url=url)
    origin = f"https://127.0.0.1:{parsed.port}"
    risk = row.get("riskWarning", {})
    require(all(type(risk.get(key)) is int for key in ("requested", "recommended", "residentViewsBefore", "residentViewsAfterAccept"))
            and risk["requested"] == risk["residentViewsBefore"] + 1 == risk["residentViewsAfterAccept"]
            and 0 < risk["recommended"] < risk["requested"], "Popup did not actually exceed its resource recommendation")
    require(all(risk.get(key) is True for key in ("noNativeChildBeforeDecision", "cancelPreservedOpener",
                "acceptAdmittedAfterDurableMapping", "mappingObservedBeforeAccept", "separateRequestAfterCancel"))
            and risk.get("acceptedPopupTabId") == row["popupTabId"]
            and isinstance(risk.get("canceledPopupTabId"), str) and risk["canceledPopupTabId"]
            and risk["canceledPopupTabId"] not in (row["openerTabId"], row["popupTabId"]),
            "Popup risk cancellation/acceptance or durable-before-native ordering is unproven")
    message = row.get("messageExchange", {})
    require(isinstance(message.get("nonce"), str) and message["nonce"].startswith("owned-popup-message-")
            and message.get("origin") == origin and message.get("sourceMatches") is True
            and type(message.get("deliveryCount")) is int and message["deliveryCount"] == 1
            and message.get("windowCloseReturnedToOpener") is True and row.get("openerReceivedMessage") is True,
            "Actual postMessage nonce/origin/window source or window.close result was not verified")
    back = row.get("uiBack", {})
    require(back.get("gesture") == "UiDevice.pressBack" and back.get("nativeProfileId") == row["openerProfileId"]
            and isinstance(back.get("popupTabId"), str) and back["popupTabId"]
            and back["popupTabId"] not in (row["openerTabId"], row["popupTabId"], risk["canceledPopupTabId"])
            and back.get("sameOpenerViewAndDocument") is True and back.get("selectedOpener") is True,
            "Actual Android Back did not preserve the exact opener")
    back_read = back.get("readback", {})
    marked(back_read, "opener after Android Back", marker, fixture_url=url)
    many = row.get("manySavedTabs", {})
    require(all(type(many.get(key)) is int for key in ("savedTabCountBefore", "savedTabCountWithPopup",
                "residentViewsBefore", "residentViewsWithPopup", "metadataOnlyTabs"))
            and many["savedTabCountBefore"] >= 32 and many["savedTabCountWithPopup"] == many["savedTabCountBefore"] + 1
            and many["residentViewsBefore"] == 2 and many["residentViewsWithPopup"] == 3
            and many["metadataOnlyTabs"] == many["savedTabCountBefore"] - many["residentViewsBefore"]
            and many.get("allMetadataMappingsDurable") is True and many.get("popupNativeProfileId") == row["openerProfileId"]
            and row.get("syntheticGoogleReturnWith32SavedTabs") is True,
            "The popup was not admitted beyond 32 durable saved-tab records")
    additional = many.get("additionalWarning")
    if additional is not None:
        require(isinstance(additional, dict) and type(additional.get("requested")) is int
                and type(additional.get("recommended")) is int and additional["requested"] == many["residentViewsWithPopup"]
                and 0 < additional["recommended"] < additional["requested"], "Invalid additional resource-warning observation")
    google = row.get("externalGoogleFallback", {})
    require(google.get("trigger") == "owned_https_302" and google.get("redirectUrl") == origin + "/test/profiles/google-redirect"
            and google.get("authorizationDestination") == "https://accounts.google.com/o/oauth2/v2/auth?state=owned-fixture-only"
            and type(google.get("redirectResponses")) is int and google["redirectResponses"] == 1
            and type(google.get("handoffCount")) is int and google["handoffCount"] == 1
            and google.get("handoffTabId") == row["openerTabId"] and google.get("handoffStartUrl") == origin + "/"
            and google.get("openerNativeProfileId") == row["openerProfileId"]
            and google.get("sameOpenerViewAndDocument") is True and google.get("existingHttpOnlyAccountRetained") is True,
            "Owned HTTPS redirect did not offer only the original site's public origin and preserve its session")
    require(all(google.get(key) is False for key in ("detachedAuthorizationUrlOffered", "realGoogleLoginTested",
                "externalBrowserLaunched", "cookieTransferClaimed")), "Controlled redirect evidence must not claim real Google sign-in or cookie transfer")
    google_read = google.get("readback", {})
    marked(google_read, "opener after Google fallback", marker, fixture_url=url)
    readbacks = (popup, opener, back_read, google_read)
    require(len({value["worker"]["challenge"] for value in readbacks}) == len(readbacks),
            "Popup/Back/Google worker readback reused an earlier challenge")
    require(isinstance(opener.get("documentId"), str) and opener["documentId"]
            and opener["documentId"] == back_read.get("documentId") == google_read.get("documentId")
            and popup.get("documentId") != opener["documentId"]
            and opener.get("session") == back_read.get("session") == google_read.get("session") == "opener-tab-local",
            "Opener document or tab-local state changed during popup return")
    server = row.get("server", {})
    require(server.get("origin") == origin and server.get("activeServerSessions") == 1
            and server.get("googleRedirectResponses") == 1, "Popup authentication or owned redirect receipt is missing")
    events = server.get("events", [])
    logins = [event for event in events if event.get("operation") == "login" and event.get("accepted") is True]
    require(len(logins) == 1 and events and events[-1].get("operation") == "whoami"
            and events[-1].get("accepted") is True and events[-1].get("account") == logins[0].get("account"),
            "Existing HttpOnly account was not rechecked after Google fallback")
    validate_input_captures(evidence, row, "independent-popup", ("before", "open", "warning", "back", "google-return"))
    return {"status": "passed", "openerProfileSharedIntentionally": True, "realGesture": True,
            "retainedLocationPreserved": True, "riskDecisionAndDurableMapping": True, "actualPostMessageAndBack": True,
            "savedTabsBeforePopup": many["savedTabCountBefore"], "ownedGoogleRedirect": True,
            "realGoogleLoginTested": False, "cookieTransferClaimed": False, "visualReviewRequired": True}


def validate_input_captures(evidence, row, prefix, stages):
    expected = {f"files/{prefix}-{name}.{extension}" for name in stages for extension in ("xml", "png")}
    captures = row.get("captures", [])
    require(len(captures) == len(expected) and set(captures) == expected, f"Missing actual {prefix} capture provenance")
    for name in stages:
        xml = evidence / prefix / f"{name}.xml"
        png = evidence / prefix / f"{name}.png"
        require(xml.is_file() and ET.parse(xml).getroot().find(".//node") is not None, f"Missing {prefix} hierarchy: {name}")
        require(png.is_file() and png.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), f"Missing {prefix} screenshot: {name}")


def validate_zoom(evidence, row):
    require(row.get("status") == "passed" and row.get("requiredMultiProfileObserved") is True
            and row.get("fixtureUrl") == FIXTURE and isinstance(row.get("nativeProfileId"), str)
            and row["nativeProfileId"] not in ("", "Default") and isinstance(row.get("tabId"), str) and row["tabId"],
            "Zoom/multitouch acceptance did not run in an actual independent fixture profile")
    settings = row.get("settings", {})
    require(all(settings.get(key) is False for key in ("supportZoom", "builtInZoomControls", "displayZoomControls")),
            "Actual WebView gesture-zoom settings remain enabled")
    require(row.get("inputSource") == "UiAutomation.injectInputEvent SOURCE_TOUCHSCREEN"
            and row.get("pagePreventedDefault") is False and row.get("sameNativeProfileViewAndDocument") is True,
            "Zoom test must use native touch input without suppressing page gestures")
    frame = row.get("frameCheckpoint", {})
    require(frame.get("method") == "WebView.postVisualStateCallback"
            and type(frame.get("requestedId")) is int and frame["requestedId"] > 0
            and type(frame.get("completedId")) is int and frame["completedId"] == frame["requestedId"]
            and frame.get("selectedAttachedView") is True,
            "Native input must follow the actual selected WebView's acknowledged visual frame")
    before, pinch, double_tap = (row.get(key, {}) for key in ("before", "pinch", "doubleTap"))
    initial = before.get("viewportScale")
    require(type(initial) in (int, float) and math.isfinite(initial) and initial > 0,
            "Initial viewport scale is unavailable")
    document = before.get("documentId")
    require(isinstance(document, str) and document, "Zoom fixture document identity is unavailable")
    for key, observation in (("geometryBefore", before), ("geometryAfterPinch", pinch),
                             ("geometryAfterDoubleTap", double_tap)):
        geometry = row.get(key, {})
        native_view = geometry.get("nativeView", {})
        geometry_scale = geometry.get("viewport", {}).get("scale")
        observation_scale = observation.get("viewportScale")
        require(geometry.get("documentId") == document and geometry.get("href") == FIXTURE
                and type(geometry_scale) in (int, float) and math.isfinite(geometry_scale)
                and type(observation_scale) in (int, float) and math.isfinite(observation_scale)
                and abs(geometry_scale - observation_scale) <= 0.01
                and native_view.get("selectedTab") == row["tabId"] and native_view.get("shown") is True
                and native_view.get("windowFocus") is True
                and all(native_view.get(name) is False for name in ("supportZoom", "builtInZoomControls", "displayZoomControls")),
                f"Input target, native zoom policy, or observed viewport changed: {key}")
    require(before.get("events") == [], "Input observations must start with an empty owned event list")
    for label, observation in (("before", before), ("pinch", pinch), ("doubleTap", double_tap)):
        scale = observation.get("viewportScale")
        require(type(scale) in (int, float) and math.isfinite(scale) and abs(scale - initial) <= 0.01
                and observation.get("documentId") == document and observation.get("touchAction") == "auto"
                and observation.get("defaultPreventedByFixture") is False,
                f"Viewport zoom, document replacement, or fixture-side gesture suppression occurred: {label}")
        events = observation.get("events")
        require(isinstance(events, list), f"Missing native input observations: {label}")
        for event in events:
            scale = event.get("scale")
            require(event.get("trusted") is True and type(scale) in (int, float) and math.isfinite(scale)
                    and abs(scale - initial) <= 0.01, f"Untrusted event or transient viewport zoom: {label}")
    downs = [event for event in pinch["events"] if event.get("type") == "pointerdown"]
    ids = [event.get("pointerId") for event in downs]
    require(len(downs) == 2 and all(type(value) is int for value in ids) and len(set(ids)) == 2
            and all(event.get("pointerType") == "touch" for event in downs)
            and isinstance(row.get("pointerIds"), list) and len(row["pointerIds"]) == 2 and set(row["pointerIds"]) == set(ids)
            and any(event.get("type") == "touchmove" and event.get("touches") == 2 for event in pinch["events"]),
            "Two independent trusted touch pointers and their simultaneous movement did not reach the page")
    require(sum(event.get("type") == "touchstart" and event.get("touches") == 1 for event in double_tap["events"]) == 2,
            "Both physical taps did not reach page input handlers")
    bounds = row.get("gestureBounds")
    require(isinstance(bounds, list) and len(bounds) == 4 and all(type(value) is int for value in bounds)
            and 0 <= bounds[0] < bounds[2] and 0 <= bounds[1] < bounds[3], "Native gesture bounds are missing or empty")
    stored = row.get("readback", {})
    marked(stored, "zoom/multitouch preserved stores")
    require(stored.get("documentId") == document, "Zoom test reloaded the original document")
    validate_input_captures(evidence, row, "independent-zoom", ("before", "after"))
    return {"status": "passed", "nativeGestureZoomDisabled": True, "trustedTwoPointerInput": True,
            "doubleTapZoomDisabled": True, "sameProfileViewAndDocument": True, "visualReviewRequired": True}


def validate_profile_ui(evidence, actual, *, required):
    case = ("dev.wut.browser.ProfileLocalizationDeviceTest", "englishAndThaiExplainProfilesAndCancelDestructiveActions")
    require(actual.get(case) is True, "Rendered profile UI must pass without skipping")
    folder = evidence / "profile-localization"
    result = read(folder / "evidence.json")
    require(result.get("status") == "passed" and result.get("fixtureUrl") == FIXTURE
            and result.get("externalNavigation") is False and result.get("destructiveActionsConfirmed") is False
            and result.get("originalSessionRestored") is True and result.get("finalDurableJournalPreserved") is True,
            "Profile UI did not preserve the owned fixture and original session")
    multi, clear = result.get("multiProfileSupported"), result.get("clearDataSupported")
    require(type(multi) is bool and type(clear) is bool, "Profile UI capability evidence is missing")
    if required:
        require(multi and clear and result.get("requiredByRun") is True, "Canonical profile UI lacks required real capabilities")
    rows = result.get("languages", [])
    require(len(rows) == 2 and {row.get("language") for row in rows} == {"en", "th"}, "Both profile UI languages are required")
    labels = {
        "en": {"New independent profile · default", "Reuse an existing profile"},
        "th": {"โปรไฟล์อิสระใหม่ · ค่าเริ่มต้น", "ใช้โปรไฟล์เดิมร่วมกัน"},
    }
    for row in rows:
        language = row["language"]
        require(row.get("status") == "passed" and row.get("persistedLanguage") == row.get("restoredLanguage") == language
                and row.get("multiProfileSupported") is multi and row.get("clearDataSupported") is clear
                and all(row.get(key) is True for key in ("newTabCancelledWithoutChanges", "ownedFixtureOnly", "noDestructiveOperationRequested")),
                f"Profile UI state changed or locale did not restore: {language}")
        require(labels[language].issubset(set(row.get("renderedNewTabLabels", [])))
                and len(row.get("renderedProfileLabels", [])) >= 3, f"Missing actual rendered profile labels: {language}")
        reopen = row.get("retainedProfileReopen", {})
        require(reopen.get("profileId") == row.get("profileId") == result.get("ownedProfileId"), "Profile UI substituted another profile")
        if multi:
            require(reopen.get("status") == "passed" and reopen.get("actualNativeProfileId") == result.get("ownedProfileId")
                    and reopen.get("retainedMarkerUnchanged") is True
                    and all(isinstance(reopen.get(key), str) and reopen[key] for key in ("closedTabId", "reopenedTabId"))
                    and reopen["closedTabId"] != reopen["reopenedTabId"], "Actual retained-profile reopen is unproven")
        else:
            require(reopen.get("status") == "unsupported" and reopen.get("buttonEnabled") is False, "Unsupported profile reopen must be disabled")
        for action, supported in (("clear", multi and clear), ("delete", multi)):
            observed = row.get(action + "Cancellation", {})
            if supported:
                require(observed.get("status") == "cancelled" and isinstance(observed.get("renderedMessage"), str)
                        and observed["renderedMessage"] and all(observed.get(key) is True for key in ("profileIdsUnchanged",
                        "tabProfileIdsUnchanged", "sameWebViewAndDocument", "noTargetOperation", "storedMarkerUnchanged")),
                        f"Destructive confirmation cancellation changed state: {language} {action}")
            else:
                require(observed.get("status") == "unsupported" and observed.get("buttonEnabled") is False
                        and all(observed.get(key) is True for key in ("disabledTapHadNoEffect", "profileIdsUnchanged",
                        "tabProfileIdsUnchanged", "sameWebViewAndDocument", "noTargetOperation"))
                        and (not multi or observed.get("storedMarkerUnchanged") is True),
                        f"Unsupported destructive operation must remain disabled: {language} {action}")
                require(isinstance(observed.get("controlClass"), str) and observed["controlClass"]
                        and type(observed.get("controlClickable")) is bool
                        and isinstance(observed.get("controlBounds"), str) and observed["controlBounds"],
                        f"Missing actual disabled action identity: {language} {action}")
                hierarchy = folder / f"{language}-{action}.xml"
                require(hierarchy.is_file(), f"Missing disabled-control hierarchy: {language} {action}")
                require(disabled_control_matches(hierarchy, observed),
                        f"The captured action is not actually disabled: {language} {action}")
        for key, suffix in (("newTab", "new-tab"), ("profiles", "profiles"), ("clear", "clear"), ("delete", "delete")):
            capture = row.get("captures", {}).get(key, {})
            for extension, field in (("xml", "hierarchy"), ("png", "screenshot")):
                require(capture.get(field) == f"files/profile-localization-{language}-{suffix}.{extension}",
                        f"Wrong profile UI capture provenance: {language} {suffix}")
                path = folder / f"{language}-{suffix}.{extension}"
                require(path.is_file(), f"Missing profile UI capture: {path}")
                require((ET.parse(path).getroot().find(".//node") is not None) if extension == "xml"
                        else path.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), f"Invalid profile UI capture: {path}")
    return {"status": "passed", "languages": ["en", "th"], "multiProfileSupported": multi,
            "clearDataSupported": clear, "cancelPreservesSession": True, "visualReviewRequired": True}


def validate_operations(evidence, actual, *, required):
    result = read(evidence / "profile-operation-evidence.json")
    flags = result.get("capabilities", {})
    supported = flags.get("MULTI_PROFILE") is True and flags.get("DELETE_BROWSING_DATA") is True
    require(result.get("fixture") == FIXTURE and isinstance(flags.get("providerVersion"), str),
            "Profile operation provider/fixture evidence is absent")
    if required:
        require(supported and flags.get("requiredByRun") is True,
                "Canonical provider must actually support scoped profile deletion")
    if not supported:
        require(not required and flags.get("status") == "unsupported", "Missing honest unsupported status")
        require(all(actual.get(("dev.wut.browser.ProfileOperationDeviceTest", method)) is False
                    for method in OPERATION_CASES), "Unsupported operations must be recorded as skipped")
        return {"status": "unsupported", "providerVersion": flags["providerVersion"]}
    for method, key in OPERATION_CASES.items():
        require(actual.get(("dev.wut.browser.ProfileOperationDeviceTest", method)) is True
                and result.get(key, {}).get("status") == "passed", f"Profile operation did not pass: {key}")
    cleared = result["scoped_clear_and_recreation"]
    require(cleared.get("profileA") != cleared.get("profileB"), "Scoped clear requires distinct profiles")
    clear_tokens = []
    unaffected_markers = []
    for name in ("firstClear", "repeatedClear"):
        row = cleared.get(name, {})
        clear_tokens.append(row.get("token"))
        require(row.get("callbackCount") == 1 and row.get("durableTargetJournalAbsent") is True
                and row.get("durableAffectedHistoryAbsent") is True and row.get("allAffectedViewsReloadedBlank") is True,
                f"Clear completion did not reach durable acknowledgement: {name}")
        callback = row.get("callback", {})
        require(all(callback.get(key) is True for key in ("success", "mainThread", "targetOperationAbsent",
                "durableTargetJournalAbsentAtCallback", "targetViewsStillDeferred", "unaffectedViewRetained")),
                f"Premature or unsuccessful clear callback: {name}")
        require(re.fullmatch(r"[0-9a-f]{64}", callback.get("snapshotCiphertextSha256AtCallback", "")),
                f"Missing actual callback snapshot fingerprint: {name}")
        unaffected_markers.append(marked(row.get("unaffectedProfileRead", {}), f"{name} unaffected profile"))
        blanks = row.get("clearedProfileReads", [])
        require(len(blanks) == 2 and len({item.get("tabId") for item in blanks}) == 2,
                f"Both shared-profile views must reload blank: {name}")
        for item in blanks:
            observed = item.get("read", {})
            require(all(key in observed and observed[key] is None for key in (*STORES, "session")),
                    f"Cleared profile retained a marker: {name}")
            worker = observed.get("worker", {})
            require(all(worker.get(key) is False for key in ("registered", "controlling", "fetchHandled")),
                    f"Cleared worker remained registered: {name}")
            inventory = item.get("inventory", {})
            require(inventory.get("databaseNames") == [] and inventory.get("cacheNames") == []
                    and inventory.get("workerRegistered") is False and inventory.get("workerControlling") is False,
                    f"Cleared profile still has owned databases/caches/workers: {name}")
    require(all(isinstance(token, str) and token for token in clear_tokens) and len(set(clear_tokens)) == 2,
            "Repeated clear must use a new durable operation identity")
    require(len(set(unaffected_markers)) == 1, "Unrelated profile changed across the two clears and recreation")
    retired = result["loaded_profile_delete"]
    require(retired.get("statusAfterRequest") == "PENDING_RESTART" and retired.get("nativeComplete") is False
            and retired.get("profileA") == retired.get("loadedNativeName")
            and retired.get("unregisteredNativeCookiePreserved") is True,
            "Loaded profile retirement must remain honest and preserve the unregistered native profile")
    require(all(isinstance(retired.get(key), str) and retired[key].strip()
                for key in ("profileNameA", "token", "unregisteredNativeProfile")),
            "Loaded retirement must retain its actual named intent and unregistered profile identity")
    affected = retired.get("affectedTabIds", [])
    require(len(affected) == 1 and isinstance(affected[0], str) and affected[0],
            "Loaded retirement must identify the exact affected tab")
    marked(retired.get("unaffectedProfileRead", {}), "retirement unaffected profile")
    return {"status": "passed", "providerVersion": flags["providerVersion"],
            "scopedClears": 2, "durableCompletionBeforeSuccess": True, "loadedDeletion": "pending_restart"}


def validate_profiles(evidence, actual, source_sha, source_root):
    for case in DEFAULT_PROFILE_CASES:
        require(actual.get(case) is True, f"Independent default/restore test cannot skip: {case}")
    independent = read(evidence / "independent-session-evidence.json")
    for method, key in INDEPENDENT_CASES.items():
        row = independent.get(key, {})
        require(actual.get(("dev.wut.browser.IndependentSessionDeviceTest", method)) is True
                and row.get("status") == "passed" and row.get("requiredMultiProfileObserved") is True
                and row.get("fixtureUrl") == FIXTURE, f"Independent-session case is incomplete: {key}")
    matrix = independent["matched_profile_matrix"].get("samples", [])
    require(len(matrix) == 6 and {(row.get("mode"), row.get("tabCount")) for row in matrix}
            == {(mode, count) for mode in ("sharedDefault", "independent") for count in (2, 4, 8)},
            "Require matched shared/independent 2/4/8-profile populations")
    all_challenges = set()
    split_observed = False
    for row in matrix:
        count = row["tabCount"]
        require(row.get("actualResidentViews") == count and row.get("switches") == 100
                and row.get("sameViewsAndDocuments") is True, "Matrix did not retain the actual requested views")
        values = row.get("readbacks", [])
        require(len(values) == count and len({value.get("tabId") for value in values}) == count,
                "Matrix readbacks do not cover every tab")
        profiles = {value.get("profileId") for value in values}
        is_independent = row["mode"] == "independent"
        require(row.get("profileCount") == (count if is_independent else 1)
                and (len(profiles) == count and "Default" not in profiles if is_independent else profiles == {"Default"}),
                "Matrix profile identity does not prove its stated session mode")
        markers, sessions = set(), set()
        for value in values:
            stored = value.get("snapshot", {})
            markers.add(marked(stored, f"matrix {row['mode']} {count}"))
            sessions.add(stored.get("session"))
            challenge = stored["worker"]["challenge"]
            require(challenge not in all_challenges, "Worker challenge was reused between readbacks")
            all_challenges.add(challenge)
        require(len(markers) == (count if is_independent else 1)
                and len(sessions) == count and None not in sessions, "Profile sharing/isolation or tab-local storage is unproven")
        if is_independent and any(pane.get("observed", 0) >= 2 and pane.get("expansionGated") is False
                                  for pane in row.get("paneRequests", [])):
            split_observed = True
        memory = row.get("memory", {})
        require(memory.get("main", {}).get("memoryIdentityVerified") is True
                and isinstance(memory["main"].get("pssKb"), int), "A measured main-process memory sample is required")
        if memory.get("rendererAttribution") == "unavailable":
            require(memory.get("verifiedMainAndRendererPssKb") is None, "Unavailable renderers cannot become a total")
    require(split_observed, "At least two actual independent panes must have opened")
    auth = independent["synthetic_auth_isolation"]
    require(all(auth.get(key) is True for key in ("aLogoutPreservesBAndDefault", "defaultLogoutPreservesB",
                "unaffectedViewsAndDocumentsRetained", "separateTabSessionStorage"))
            and auth.get("sharedPositiveControls") == 2 and auth.get("server", {}).get("activeServerSessions") == 1,
            "Actual synthetic login/logout isolation and sharing controls must pass")
    popup = validate_popup(evidence, independent["popup_profile_sharing"])
    zoom = validate_zoom(evidence, independent["zoom_multitouch"])
    operations = validate_operations(evidence, actual, required=True)
    profile_ui = validate_profile_ui(evidence, actual, required=True)
    upgrade = evidence / "profile-upgrade"
    result = read(upgrade / "result.json")
    require(result.get("status") == "passed" and result.get("beforeVersionCode") == 4
            and result.get("afterVersionCode") == 5 and result.get("ownedProfileCount") == 8
            and result.get("retainedClosedProfiles") == 1 and result.get("downgradeUsed") is False
            and result.get("uninstallOrDataClearBetweenPhases") is False, "Independent-profile install-r gate is incomplete")
    for key in ("exactProfileIdsPreserved", "allFivePersistentMarkersPreserved", "pendingRetirementCompletedInFreshProcess",
                "unknownNativeProfilePreserved", "originalTabAndProfileMetadataPreserved"):
        require(result.get(key) is True, f"Missing independent-profile upgrade proof: {key}")
    require(result.get("temporaryPageContinuityClaimed") is False, "Temporary page state must not be guaranteed")
    manifests = [read(upgrade / name) for name in ("source-before-seed.json", "source-before-update.json")]
    require(manifests[0] == manifests[1] and manifests[0].get("gitHead") == source_sha,
            "Profile seed/update source changed or differs from this release")
    rows = manifests[0].get("files", [])
    require(rows and len({row.get("path") for row in rows}) == len(rows), "Empty or duplicate source manifest")
    expected_paths = {path.relative_to(source_root).as_posix()
                      for folder in ("app/src", "core/src", "gradle")
                      for path in (source_root / folder).rglob("*") if path.is_file()}
    expected_paths.update(("build.gradle.kts", "settings.gradle.kts", "gradle.properties",
                           "app/build.gradle.kts", "core/build.gradle.kts", "scripts/profile-upgrade-device-test.sh"))
    require({row.get("path") for row in rows} == expected_paths, "Profile source manifest omits a build input")
    for row in rows:
        path = Path(row["path"])
        require(not path.is_absolute() and ".." not in path.parts, "Unsafe source manifest path")
        source = source_root / path
        require(source.is_file() and hashlib.sha256(source.read_bytes()).hexdigest() == row.get("sha256"),
                f"Profile upgrade source differs from exact release file: {path}")
    digest = hashlib.sha256(json.dumps(rows, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    require(digest == manifests[0].get("sourceSha256") == result.get("sourceSha256"), "Profile source digest mismatch")
    checkpoint_bytes = (upgrade / "checkpoint.json").read_bytes()
    checkpoint_sha = hashlib.sha256(checkpoint_bytes).hexdigest()
    checkpoint = json.loads(checkpoint_bytes)
    expected = {row["profileId"]: row for row in checkpoint.get("profiles", [])}
    require(len(expected) == 8 and "Default" not in expected and len({row["marker"] for row in expected.values()}) == 8,
            "Seed must contain eight distinct independent profiles and values")
    closed = [row for row in expected.values() if row.get("retainedClosed") is True]
    require(len(closed) == 1 and checkpoint.get("closedProfileId") == closed[0]["profileId"],
            "Checkpoint must identify exactly one retained closed profile")
    closed_id = closed[0]["profileId"]
    require(checkpoint.get("runToken") == result.get("runToken") and checkpoint_sha == result.get("checkpointSha256"),
            "Independent-profile checkpoint was replaced or belongs to another run")
    phase_pids = []
    phase_methods = {"seed": "seedIndependentProfiles", "preflight": "verifyIndependentProfilesBeforeUpgrade",
                     "verify": "verifyIndependentProfilesAfterUpgrade"}
    for phase, code, apk_key in (("seed", 4, "baselineApkSha256"), ("preflight", 4, "baselineApkSha256"),
                                 ("verify", 5, "candidateApkSha256")):
        stats = read(upgrade / f"{phase}-junit.json")
        require(stats.get("tests") == stats.get("passed") == 1 and stats.get("failed") == stats.get("skipped") == 0
                and stats.get("runnerCompleted") is True and stats.get("incompleteTests") == 0,
                f"Profile upgrade phase did not actually complete: {phase}")
        junit = ET.parse(upgrade / f"{phase}-junit.xml").getroot()
        require([(case.get("classname"), case.get("name")) for case in junit.iter("testcase")]
                == [("dev.wut.browser.ProfileUpgradeDeviceTest", phase_methods[phase])]
                and not any(junit.iter("failure")) and not any(junit.iter("error")) and not any(junit.iter("skipped")),
                f"Wrong or skipped profile upgrade JUnit phase: {phase}")
        observed = read(upgrade / f"{phase}.json")
        require(observed.get("status") == "passed" and observed.get("phase") == phase
                and observed.get("runToken") == result.get("runToken") and observed.get("installedVersionCode") == code
                and observed.get("installedApkSha256") == result.get(apk_key)
                and observed.get("originalMetadataPreserved") is True, f"Wrong profile phase provenance: {phase}")
        require(checkpoint.get("expectedFullscreenMode") == "WITH_TABS"
                and observed.get("fullscreenMode") == checkpoint["expectedFullscreenMode"],
                f"Remembered full-screen mode did not survive the profile phase: {phase}")
        phase_pids.append(observed.get("pid"))
        if phase == "seed":
            require(observed.get("seedCheckpointSha256") == checkpoint_sha, "Seed checkpoint digest differs")
            for row in expected.values():
                value = row.get("finalSeedReadback", {})
                marked(value, f"seed {row['profileId']}", row["marker"])
                challenge = value["worker"]["challenge"]
                require(challenge not in all_challenges, "Seed worker response reused another challenge")
                all_challenges.add(challenge)
            continue
        require(observed.get("freshProcessVerified") is True and observed.get("noStorageReseedDuringReadback") is True
                and observed.get("immutableCheckpointSha256") == checkpoint_sha, f"Phase did not preserve the immutable seed: {phase}")
        values = observed.get("profiles", [])
        require(len(values) == 8 and {row.get("profileId") for row in values} == set(expected),
                f"Phase does not cover the exact eight profiles: {phase}")
        for row in values:
            require(row.get("nativeProfileId") == row["profileId"] and row.get("readOnlyStorageOperation") is True,
                    f"Profile was substituted or reseeded: {phase}")
            is_closed = row["profileId"] == closed_id
            require(row.get("retainedClosedProfileReopened") is is_closed,
                    f"Wrong retained-profile restoration evidence: {phase}")
            require(isinstance(row.get("tabId"), str) and row["tabId"]
                    and ((row["tabId"] != expected[row["profileId"]]["tabId"]) if is_closed
                         else (row["tabId"] == expected[row["profileId"]]["tabId"])),
                    f"Open tab identity or reopened closed-profile identity changed incorrectly: {phase}")
            marked(row.get("storage", {}), f"{phase} {row['profileId']}", expected[row["profileId"]]["marker"])
            challenge = row["storage"]["worker"]["challenge"]
            require(challenge not in all_challenges, "Fresh-process worker response reused a prior phase challenge")
            all_challenges.add(challenge)
        retired = observed.get("retirement", {})
        require(retired.get("profileId") == checkpoint["retirement"]["profileId"]
                and retired.get("seedToken") == checkpoint["retirement"]["token"]
                and all(retired.get(key) is True for key in ("nativeAbsent", "appRegistryAbsent", "pendingIntentRemoved")),
                f"Exact pending deletion did not finish in a fresh process: {phase}")
        unknown = observed.get("unknownNativeProfile", {})
        require(unknown.get("profileId") == checkpoint["unknownNativeProfile"]["profileId"]
                and all(unknown.get(key) is True for key in ("nativePresent", "appRegistryAbsent", "cookieRetained")),
                f"Unregistered native profile was altered: {phase}")
    require(all(isinstance(pid, int) and pid > 0 for pid in phase_pids) and len(set(phase_pids)) == 3,
            "Seed/preflight/update must run in three observed processes")
    return {"status": "passed", "populations": [2, 4, 8], "sharedDefaultControls": True,
            "persistentStores": list(STORES), "actualIndependentSplit": True, "operations": operations, "websitePopup": popup, "websiteZoom": zoom,
            "profileUi": profile_ui,
            "profileUpgrade": "passed_code_4_to_5_eight_profiles", "closedProfileRetained": True,
            "unknownNativeProfilesPreserved": True,
            "rememberedFullscreenModePreserved": True,
            "scope": "Owned fixtures; synthetic login is live-server evidence, persistent cookies are separately checked across process/update. No real-game session continuity claim."}
