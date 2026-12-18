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


BASELINE_SOURCE = "5f21f0e176c8af195dac11141b30046b53f3402b"
BASELINE_SHA256 = "40c7abcd0f0573f4e62618b990292fe09b8af068119bb1f6583afb7c06b6f6fe"
BASELINE_VERSION, BASELINE_CODE = "0.5.2", 28
# Store the literal published filenames so changing the release pair without
# refreshing any of the four ZIP digests fails the version tests.
BASELINE_ZIPS = {
    "wut-browser-0.5.2-arm64-v8a.apk.zip": "af7678dfd325f087d992cadcbc3188239e3594dc778b80a726f0664c1615a3f1",
    "wut-browser-0.5.2-armeabi-v7a.apk.zip": "ba0f39fcec84ed5f2be66c9456a29deda2a0f2bc3291d1a8cfe31b793dfadf2f",
    "wut-browser-0.5.2-x86.apk.zip": "df428a3287839ea6e476a80c97867d242f747ab155853915a3b4911efb80f568",
    "wut-browser-0.5.2-x86_64.apk.zip": "b6e3311a6fee438821cf62a2963e906733952ed3b970102e2c0ca87f84388bc2",
}
VERSION, CODE = "0.5.3", 29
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
