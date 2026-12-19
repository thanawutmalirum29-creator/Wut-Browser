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


BASELINE_SOURCE = "5b87fbe2f51119d00ce20138771aa9cc56009d5f"
BASELINE_SHA256 = "523e0470e896b2049e08d30e4a5e166fec44ceccfa4d9d2bd297da5627219508"
BASELINE_VERSION, BASELINE_CODE = "0.6.1", 37
# Bind each patch to the exact published APK ZIP for its ABI.
BASELINE_ZIPS = {
    "wut-browser-0.6.1-arm64-v8a.apk.zip": "7b809a7fed81cbeff4288ef9a014d2026c41eeda61f1fb30d1d71683873a5328",
    "wut-browser-0.6.1-armeabi-v7a.apk.zip": "365a9d15487983f7afb6e1ff0844d097cf42eeb6b9173145bc07bd677c68c636",
    "wut-browser-0.6.1-x86.apk.zip": "9602ea6007a6543b938480182f8f40e9f16e76b9840892282564cc324ad700e8",
    "wut-browser-0.6.1-x86_64.apk.zip": "aad7fe69dc0e1c2e8bd3d9667c494e6d3a4703057ae1bd3ad1c0498113bf4734",
}
VERSION, CODE = "0.6.2", 38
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
