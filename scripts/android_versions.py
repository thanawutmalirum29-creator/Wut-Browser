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


BASELINE_SOURCE = "b8a4d67a61cbe0e94d04314edcc8135d24f1e2fb"
BASELINE_SHA256 = "b331c9885168632fc9dda1f6f88595cf0d91efcf28d2ab3a6a2e1ddafdd79fe7"
BASELINE_VERSION, BASELINE_CODE = "0.6.8", 44
BASELINE_ZIPS = {
    "wut-browser-0.6.8-arm64-v8a.apk.zip": "0d9ffa17f4a1b4292d2d533ce100142ca1ad899e95a26724cd003fd3a4eaf878",
    "wut-browser-0.6.8-armeabi-v7a.apk.zip": "801fe75a35c8b80bd8a437e63775c668af7590dda3782d8dae1c923d0c9e256d",
    "wut-browser-0.6.8-x86.apk.zip": "fe8dce06f6943a1e1daa05faca23b221f50bc44ed598f9d892b1242e1b1355b0",
    "wut-browser-0.6.8-x86_64.apk.zip": "fef3e08ad5945be555282e892f130ced4bec3b3df5bada58cf4a86b52c6dd2ad"
}
VERSION, CODE = "0.6.9", 45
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
