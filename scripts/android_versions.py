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


BASELINE_SOURCE = "386515c3f91db17dc92dbeb4b4c35d113fc9d781"
BASELINE_SHA256 = "40f0f2c1653ead95650b4552a2ad698e344848468d4bc7a19e8dcd3fb93e820f"
BASELINE_VERSION, BASELINE_CODE = "0.7.2", 48
BASELINE_ZIPS = {
    "wut-browser-0.7.2-arm64-v8a.apk.zip": "be641af2b3491eab3e7912c3018fb73b54fd6bda274761bdb7586a02e6593dd3",
    "wut-browser-0.7.2-armeabi-v7a.apk.zip": "fd74a0af198b81852b8eab97e50f66f344fa427d22a080c2e2586b083937106d",
    "wut-browser-0.7.2-x86.apk.zip": "3caae66dd2856cb3fedaa49cb7d4371876f4a2600c1bae72f771bbfdfaff2c2d",
    "wut-browser-0.7.2-x86_64.apk.zip": "cf5da3c8331b5b1fad106756b01f5018bbd7356f052dde0cffa11f8e7172e2ba",
}
VERSION, CODE = "0.7.3", 49
# Android/Web only; neither the Cloud Host source nor published image is relabeled.
ANDROID_WEB_ONLY = (VERSION, CODE, BASELINE_VERSION, BASELINE_CODE) == ("0.7.3", 49, "0.7.2", 48)
CLOUD_SOURCE_VERSION = "0.7.0" if ANDROID_WEB_ONLY else VERSION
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
