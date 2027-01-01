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


BASELINE_SOURCE = "947303e02ce5e4ec7a2636b8a3163849a8f2c4d9"
BASELINE_SHA256 = "7a517eae153b9ea99ea85fb5516d33ba84b71d8344bf76b62979ca4846189534"
BASELINE_VERSION, BASELINE_CODE = "0.6.9", 45
BASELINE_ZIPS = {
    "wut-browser-0.6.9-arm64-v8a.apk.zip": "fdce574398c9a675bfa8f99b659734f50a2db8f94bb42c1adf6a0e1d79fb5f3c",
    "wut-browser-0.6.9-armeabi-v7a.apk.zip": "7039ed2e1e14b05cdab6990489b82a249693807cb682d22903b0acecf033dede",
    "wut-browser-0.6.9-x86.apk.zip": "bd15e7f8c8d2c4d82e0f1513d6375f8f4b789f0fac111806fa7bf0edc9b7cb1c",
    "wut-browser-0.6.9-x86_64.apk.zip": "2cbb3eafb8caf22d4752f73d71eef46c02e534eb44952bbcdea016396773661f",
}
VERSION, CODE = "0.7.1", 47
# One release only: 0.7.0 never published; Android/Web 0.7.1 advances
# beyond the reserved 0.7.0 code without relabeling any other artifact.
ANDROID_WEB_ONLY = (VERSION, CODE, BASELINE_VERSION, BASELINE_CODE) == ("0.7.1", 47, "0.6.9", 45)
CLOUD_SOURCE_VERSION = "0.7.0" if ANDROID_WEB_ONLY else VERSION
if not ANDROID_WEB_ONLY and (VERSION != next_stable(BASELINE_VERSION) or CODE != BASELINE_CODE + 1):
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
