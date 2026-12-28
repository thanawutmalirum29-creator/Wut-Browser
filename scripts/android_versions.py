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


BASELINE_SOURCE = "a854657757275e17e7114f27669d369e35234edd"
BASELINE_SHA256 = "a1857941f28f4fb812a0ec891d93830e9925a09d1937e1e0f1153e13b5527a67"
BASELINE_VERSION, BASELINE_CODE = "0.6.6", 42
BASELINE_ZIPS = {
    "wut-browser-0.6.6-arm64-v8a.apk.zip": "b53cde41170e01a251d8358c11803af552738ac8534832eab9929dcac5fa62ec",
    "wut-browser-0.6.6-armeabi-v7a.apk.zip": "86e66797efa9eafd9285019d985b2fcacc7a3bfc3a318be905af49f8a2feeaf9",
    "wut-browser-0.6.6-x86.apk.zip": "2767fd56ad25212c0e12aec501667978751838b8e27cabd233ff4a5ed425fefb",
    "wut-browser-0.6.6-x86_64.apk.zip": "b40af8bbe921ad2c9cda8b0cd9ad155c7c7a3de50449d6bd671eb0d6c8d591d6"
}
VERSION, CODE = "0.6.7", 43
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
