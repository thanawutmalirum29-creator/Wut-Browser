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


BASELINE_SOURCE = "f384e8be1d3156258db809ab46050658db8e7902"
BASELINE_SHA256 = "207303d6d85caa869277345fc17ae33f39c0b50db8362846459ec1c03b6ad304"
BASELINE_VERSION, BASELINE_CODE = "0.6.7", 43
BASELINE_ZIPS = {
    "wut-browser-0.6.7-arm64-v8a.apk.zip": "1d7e75d59c4ba8dd2f3060d0c8dcaccda21f2be9c02a7a023a226d89a5bd365c",
    "wut-browser-0.6.7-armeabi-v7a.apk.zip": "0c4405a893a3af5fd48a14234dbee6dc6265df1e10d86a20055059cd86e2dc6f",
    "wut-browser-0.6.7-x86.apk.zip": "403748e1bfc971fefca9717bbe7adb19f686a7a9ac289cecf602d497084e0fab",
    "wut-browser-0.6.7-x86_64.apk.zip": "3334c08cf2673798a5d2cc6d7b293014078cce08fe6cf1ebb95b58c5ba1b377e"
}
VERSION, CODE = "0.6.8", 44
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
