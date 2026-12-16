"""Partition the API 35 regression inventory for draft development checks."""
from pathlib import Path
import sys

from android_shards import gate, provider, reparse, verify_inputs
from merge_evidence import check, digest

# The gaming validator also checks this emulator's WebView and SDK against
# device-test-evidence.json. Keep one mandatory Browser case on that emulator.
ACTIVITY = ("dev.wut.browser.BrowserDeviceTest", "metadataRestoresAfterActivityRecreationWithSameProfileAndTabSettings")
GROUPS = {
    "controls": ("GamingControlsDeviceTest",),
    "display": ("AdaptiveDeviceTest", "NetworkDeviceTest"),
    "cloud-sessions": ("CloudPlayerDeviceTest", "UnifiedCloudDeviceTest"),
    "languages": ("LocalizationDeviceTest", "ProfileLocalizationDeviceTest"),
    "profiles": ("IndependentSessionDeviceTest", "ProfileOperationDeviceTest"),
    "browser-store": ("BrowserDeviceTest", "SessionStoreDeviceTest"),
}


def partition(inventory):
    owners = {}
    for group, classes in GROUPS.items():
        for name in classes:
            check(name not in owners, f"Duplicate API 35 class: {name}")
            owners[name] = group
    check(set(owners) == set(gate.REGRESSION_CASES) and ACTIVITY in inventory, "API 35 group definitions are stale")
    parts = {group: set() for group in GROUPS}
    for case in inventory:
        owner = "controls" if case == ACTIVITY else owners[case[0].split(".")[-1]]
        parts[owner].add(case)
    check(all(parts.values()), "Empty API 35 group")
    return parts


def select(group, root):
    cases = gate.regression_cases(root)
    if group != "all":
        check(group in GROUPS, "Unknown API 35 group")
        cases = partition(cases)[group]
    order = {"dev.wut.browser." + name: i for i, name in enumerate(gate.REGRESSION_CASES)}
    return [{"class": klass, "method": method}
            for klass, method in sorted(cases, key=lambda case: (order[case[0]], case[1]))]


def verify_group(root, group):
    expected = select(group, Path.cwd())
    actual = reparse(root)
    check(gate.read_json(root / "selected-cases.json") == expected and
          set(actual) == {(row["class"], row["method"]) for row in expected},
          f"Wrong selection or missing API 35 tests in {group}")
    return actual


def verify_groups(roots, source, bundle):
    check(set(roots) == set(GROUPS), "Expected every API 35 group exactly once")
    actual = {}
    reference = None
    for group, root in roots.items():
        gate.validate_api35_device(root, source, group)
        verify_inputs(root, "api35-regression", bundle)
        device = (digest(root / "device-fingerprint.txt"), provider(root), digest(root / "emulator-image-package.xml"))
        if reference is None:
            reference = device
        check(device == reference, f"Different API 35 device or WebView in {group}")
        found = verify_group(root, group)
        check(actual.keys().isdisjoint(found), f"Duplicate API 35 case in {group}")
        actual.update(found)
    check(set(actual) == gate.regression_cases(Path.cwd()), "Incomplete API 35 coverage")
    gate.validate_api35_observations(actual, roots["profiles"], roots["controls"], roots["display"], roots["languages"])
    return dict(tests=len(actual), passed=sum(actual.values()), skipped=len(actual)-sum(actual.values()))


if __name__ == "__main__":
    action, group, folder = sys.argv[1:]
    check(action == "check" and group in GROUPS, "Invalid API 35 group check")
    verify_group(Path(folder), group)
