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


BASELINE_SOURCE = "ec46c4c02cb6f2a19a5a95e582a2147d3fc542c7"
BASELINE_SHA256 = "e4466d0aa517dfeefe13c013218ad7eb3955a55fb8ab7a847387161cb1d32cae"
BASELINE_VERSION, BASELINE_CODE = "0.6.5", 41
# Bind each patch to the exact published APK ZIP for its ABI.
BASELINE_ZIPS = {
    "wut-browser-0.6.5-arm64-v8a.apk.zip": "f0ccaeb19843acdb87a4e88c3f32977af226a289ce7b35dfcd0ef83edf3757b0",
    "wut-browser-0.6.5-armeabi-v7a.apk.zip": "3bfbd5009981d627d0869c4caf7d4877a789cc781300bdd7d43154b6c6b0a500",
    "wut-browser-0.6.5-x86.apk.zip": "e520f6bbaa78b946e802a7ab94c709d8165a5782f7e410b4cb7a49cef53213df",
    "wut-browser-0.6.5-x86_64.apk.zip": "943611d4094e6935c5ca6efbaa5de95fd844d2b471fecb9771dd8a4804bcaf2e",
}
VERSION, CODE = "0.6.6", 42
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
