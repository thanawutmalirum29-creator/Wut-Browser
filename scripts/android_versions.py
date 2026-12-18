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


BASELINE_SOURCE = "0ca3a4a808154bd4937de2d3d5fd23e652149db7"
BASELINE_SHA256 = "61906ade340666ba9a63e2d14e4632ed16a42552e892e5f397b018b3ac6b186d"
BASELINE_VERSION, BASELINE_CODE = "0.5.7", 33
# Store the literal published filenames so changing the release pair without
# refreshing any of the four ZIP digests fails the version tests.
BASELINE_ZIPS = {
    "wut-browser-0.5.7-arm64-v8a.apk.zip": "01f8054597bf2c27c87a3a9f1375bc9a16f576dcff3daa645e7ba51999c3416c",
    "wut-browser-0.5.7-armeabi-v7a.apk.zip": "64e6f87bf5c764af584a197b3747d47c6644c17e564c1ca3c93d0cf77d984416",
    "wut-browser-0.5.7-x86.apk.zip": "4da1e9febcc733662963bda84c110f56c79ec5da5bd9e35badad281e66d22e27",
    "wut-browser-0.5.7-x86_64.apk.zip": "f3a3dda67d110fd5b3292a890688350933d5fd0b02f0f8896a441343634a5676",
}
VERSION, CODE = "0.5.8", 34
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
