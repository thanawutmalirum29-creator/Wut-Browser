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


BASELINE_SOURCE = "a6be59265cb46cb9e9142a8ad5e64a05300ac652"
BASELINE_SHA256 = "a54b0537ca9c6cee4d8f601d1f7441c8d3577061df6b4196a0ed6bd959bfccaa"
BASELINE_VERSION, BASELINE_CODE = "0.5.3", 29
# Store the literal published filenames so changing the release pair without
# refreshing any of the four ZIP digests fails the version tests.
BASELINE_ZIPS = {
    "wut-browser-0.5.3-arm64-v8a.apk.zip": "a63daeffedc1c4acac371dbe5a1ccd74bad6a1242551993978a8a16f72dec220",
    "wut-browser-0.5.3-armeabi-v7a.apk.zip": "2caf5ed70cc1ecb6559f4e04d1cf7e876c6a044b41f0e122dea3328b6e9793b8",
    "wut-browser-0.5.3-x86.apk.zip": "a1a5fa88d2a4cf385afae5ee3594806787998103e09ad7dec43783e02167aa1d",
    "wut-browser-0.5.3-x86_64.apk.zip": "ffd85506b3b5c4822613236ce77ddc4ae07e6344f09aaa58347dcdbbde4a4329",
}
VERSION, CODE = "0.5.4", 30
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
