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


BASELINE_SOURCE = "92ec32faa5db69ef3a8d1ac3f4013144bef7abcf"
BASELINE_SHA256 = "7814e118828cd35085473e6d4c51a4bdf6e02d7581a52b3d2bc3ed8066f35099"
BASELINE_VERSION, BASELINE_CODE = "0.5.9", 35
# Store the literal published filenames so changing the release pair without
# refreshing any of the four ZIP digests fails the version tests.
BASELINE_ZIPS = {
    "wut-browser-0.5.9-arm64-v8a.apk.zip": "f9f64bf5d79944035173f80fd1d36d92276af9ef960a555851893e14fe07be3f",
    "wut-browser-0.5.9-armeabi-v7a.apk.zip": "430f71f3ed52071f09677654ba989dbc687fb7ac2ec78198e42dc081ddb8fb11",
    "wut-browser-0.5.9-x86.apk.zip": "565c55b265e780d28dd6033da768030ccde7f9f3864e7d6e59f1d7539e8fda47",
    "wut-browser-0.5.9-x86_64.apk.zip": "bfc11374adc85895d0f11ecc9fc7a9284c0cf9e97cf76c2170fec2b003244da5",
}
VERSION, CODE = "0.6.0", 36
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
