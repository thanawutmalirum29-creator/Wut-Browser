"""Reviewed Android release pair. Keep debug, production and evidence consumers in lockstep."""
BASELINE_SOURCE = "335984a24058ef606bbdf323f34084e224ab8296"
BASELINE_SHA256 = "59a92a070498b7fb9135e4de068bd2cb4420c3dcd670d0574991d1ddd3f48c73"
BASELINE_VERSION, BASELINE_CODE = "0.4.6", 22
VERSION, CODE = "0.4.7", 23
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
