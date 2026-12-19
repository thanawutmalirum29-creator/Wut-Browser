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


BASELINE_SOURCE = "16df6e80abb08c5eff344eca0853a42e8195a3d3"
BASELINE_SHA256 = "95aeab0958cac8e8a9836166d9ef2a9a145a9abe2c54a75a87aeb7691534dc60"
BASELINE_VERSION, BASELINE_CODE = "0.6.2", 38
# Bind each patch to the exact published APK ZIP for its ABI.
BASELINE_ZIPS = {
    "wut-browser-0.6.2-arm64-v8a.apk.zip": "e26b0261a91a57feafbbb0a08826f5c9a25fb93789db2a2c7895fa1fb0395fe3",
    "wut-browser-0.6.2-armeabi-v7a.apk.zip": "c03868c16f64a247481f8783801af4d038ec405e75dc7f8764552aa78161abc8",
    "wut-browser-0.6.2-x86.apk.zip": "f5a4d2da9f08e84a149e305a8102a2aff1cf7f39ab816eba6332b87ffc85bc6d",
    "wut-browser-0.6.2-x86_64.apk.zip": "23ab286f7c3ab9af0edb97b9b9c7665ee11c2f2bc05c635adebd97885064ad7b",
}
VERSION, CODE = "0.6.3", 39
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
