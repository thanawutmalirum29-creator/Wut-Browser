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


BASELINE_SOURCE = "379f951265f89e042674bdaef56ea9e74614e4a1"
BASELINE_SHA256 = "6088be62625ea9ea408954b789fd1dfef2e4f66c607542cad25ad846b8d1ef26"
BASELINE_VERSION, BASELINE_CODE = "0.5.6", 32
# Store the literal published filenames so changing the release pair without
# refreshing any of the four ZIP digests fails the version tests.
BASELINE_ZIPS = {
    "wut-browser-0.5.6-arm64-v8a.apk.zip": "748a2eb05b4da7b1e8c466e2d188b9d8b115a2c352819937ff3ef19658bc5c59",
    "wut-browser-0.5.6-armeabi-v7a.apk.zip": "b121f246c4d586aca3833933b05047d2afda60f38520b26711508a80fa2c23c7",
    "wut-browser-0.5.6-x86.apk.zip": "cd92fa8316438e9abf558fab836bce0bae744e3b0ff0445b4ea18aa808863e51",
    "wut-browser-0.5.6-x86_64.apk.zip": "e66d30bf5caf0473eca3542c814efb08647f25851fcd143aaecba2594be6df84",
}
VERSION, CODE = "0.5.7", 33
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
