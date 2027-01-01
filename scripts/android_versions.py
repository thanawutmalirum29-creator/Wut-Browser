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


BASELINE_SOURCE = "d785316de554b7f80b020aafff161f77552b2db0"
BASELINE_SHA256 = "57e1a558aa8d632f4c84fc412de59582766c20d215b4a55df32480e1f5d346fa"
BASELINE_VERSION, BASELINE_CODE = "0.7.1", 47
BASELINE_ZIPS = {
    "wut-browser-0.7.1-arm64-v8a.apk.zip": "fad1a0137db09fe6d427eac1ab0c558f5a9f915c54041442b0e4022a8f72d820",
    "wut-browser-0.7.1-armeabi-v7a.apk.zip": "e4cc4daa8ff3267a5bde918beaa674fe09116933f82db3b96806f3d7878e31b7",
    "wut-browser-0.7.1-x86.apk.zip": "c463c1cde799e30a4b5ee655384478835c760f519cad006a394d73c76c63eab7",
    "wut-browser-0.7.1-x86_64.apk.zip": "93a65d3e15f51dc2bc2e79b6d2f11e60a55ab9d7d11136f9448c33d5d97edab1",
}
VERSION, CODE = "0.7.2", 48
# Android/Web only; neither the Cloud Host source nor published image is relabeled.
ANDROID_WEB_ONLY = (VERSION, CODE, BASELINE_VERSION, BASELINE_CODE) == ("0.7.2", 48, "0.7.1", 47)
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
