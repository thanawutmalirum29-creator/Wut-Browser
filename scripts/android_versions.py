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


BASELINE_SOURCE = "f4ddc93e301f91e9b5882fc3b535017093060a8a"
BASELINE_SHA256 = "39a9507e088817adc2cc6516be11e1df9fc8145c240d1571455e99705ed6bd09"
BASELINE_VERSION, BASELINE_CODE = "0.6.0", 36
# Bind each patch to the exact published APK ZIP for its ABI.
BASELINE_ZIPS = {
    "wut-browser-0.6.0-arm64-v8a.apk.zip": "5a6811cf525c7e097ffc072fc65b4cca5333ab2e1b2954e60244142db454bf5c",
    "wut-browser-0.6.0-armeabi-v7a.apk.zip": "6b9aa8a0a32767a279406752b10d3446c76f4b87cc8fa235cd9fb22c91b2a1b0",
    "wut-browser-0.6.0-x86.apk.zip": "133ac130f11f9f76fdf27aa9f96150a4ee8e97ee1bdad957be9a84f90bafd82b",
    "wut-browser-0.6.0-x86_64.apk.zip": "0553ab600ab1297efc1f277945588a56d9148fdf18e11d2f15ac7fe60628ab4f",
}
VERSION, CODE = "0.6.1", 37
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
