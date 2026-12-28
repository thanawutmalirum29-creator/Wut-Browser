"""Reviewed Android release pair. Keep debug, production and evidence consumers in lockstep."""
import re


def next_stable(version: str) -> str:
    """Carry patch and minor after 9. The major component may grow."""
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)\.[0-9]\.[0-9]", version):
        raise ValueError(f"Invalid Wut stable version {version!r}")
    major, minor, patch = map(int, version.split("."))
    carry, patch = divmod(patch + 1, 10)
    carry, minor = divmod(minor + carry, 10)
    return f"{major + carry}.{minor}.{patch}"


BASELINE_SOURCE = "edc173ea993728ba5c2c2ac606ec011ab65473f9"
BASELINE_SHA256 = "cb29a03d8da0ac174bf77cd272c2da7a1660f767dd6bf96dfb2ba7e097213a18"
BASELINE_VERSION, BASELINE_CODE = "0.6.4", 40
# Bind each patch to the exact published APK ZIP for its ABI.
BASELINE_ZIPS = {
    "wut-browser-0.6.4-arm64-v8a.apk.zip": "cd53f33a583bd4b8666a6849e54ba48742efb8be26b84f8a545d202d76310b8e",
    "wut-browser-0.6.4-armeabi-v7a.apk.zip": "413c9b05ece4468562f183f86c83d59a4f65a1b0f9e57011724bef432062d095",
    "wut-browser-0.6.4-x86.apk.zip": "bc8fb837a47ebb4be59b47ddea734114f146ef4c549ab64c203038bf915e71e8",
    "wut-browser-0.6.4-x86_64.apk.zip": "3c1542525eea967e8a15b49275f2db84b8f46441b73d4d5bf060eae1f660c0a2",
}
VERSION, CODE = "0.6.5", 41
if VERSION != next_stable(BASELINE_VERSION) or CODE != BASELINE_CODE + 1:
    raise ValueError("Stable version and Android code must follow the last published release")
NEXT_CODE = CODE + 1  # Disposable same-source upgrade only. Never a production APK.
SEQUENCE = [
    f"full-suite-code{CODE}",
    f"profile-upgrade-{CODE}-to-{NEXT_CODE}",
    f"published-source-{BASELINE_CODE}-to-{CODE}",
    f"same-source-{CODE}-to-{NEXT_CODE}",
]

SHARDS = dict(zip(("full-suite", "profile-upgrade", "published-source-migration", "same-source-upgrade"),
                  SEQUENCE, strict=True))

# Keep each clause together. Weights are TestRunner durations from PR 17.
GROUPS = {
    "cloud-sessions": ("CloudPlayerDeviceTest", "AndroidHostDeviceTest", "UnifiedCloudDeviceTest"),
    "browser-cloud": ("BrowserDeviceTest", "SessionStoreDeviceTest", "UpgradeDeviceTest",
                      "ProfileUpgradeDeviceTest", "OfficialGameSmokeDeviceTest"),
    "isolation": ("IndependentSessionDeviceTest", "ProfileOperationDeviceTest"),
    "localization": ("LocalizationDeviceTest",),
    "network-profiles": ("NetworkDeviceTest", "ProfileLocalizationDeviceTest"),
    "controls": ("AdaptiveDeviceTest", "GamingControlsDeviceTest"),
}
UPGRADES = tuple(name for name in SHARDS if name != "full-suite")
SHARDS.update({name: f"{name}-code{CODE}" for name in GROUPS})


if __name__ == "__main__":
    print(BASELINE_SOURCE, BASELINE_VERSION, BASELINE_CODE, VERSION, CODE, NEXT_CODE)
