"""Reviewed Android release pair. Keep debug, production and evidence consumers in lockstep."""
BASELINE_SOURCE = "db081b5fa7c8ac419d26e820cc03ce01991bdfa3"
BASELINE_SHA256 = "f397cbbe918afdc337019638efc53bc223b02bacb64879310739f492e9fb74ca"
BASELINE_VERSION, BASELINE_CODE = "0.1.5", 6
VERSION, CODE = "0.1.6", 7
NEXT_CODE = CODE + 1  # Disposable same-source upgrade only. Never a production APK.
SEQUENCE = [
    f"full-suite-code{CODE}",
    f"profile-upgrade-{CODE}-to-{NEXT_CODE}",
    f"published-source-{BASELINE_CODE}-to-{CODE}",
    f"same-source-{CODE}-to-{NEXT_CODE}",
]

SHARDS = dict(zip(("full-suite", "profile-upgrade", "published-source-migration", "same-source-upgrade"),
                  SEQUENCE, strict=True))

if __name__ == "__main__":
    print(BASELINE_SOURCE, BASELINE_VERSION, BASELINE_CODE, VERSION, CODE, NEXT_CODE)
