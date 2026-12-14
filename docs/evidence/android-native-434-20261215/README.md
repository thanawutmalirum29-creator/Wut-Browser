# Fresh Android evidence for reviewed candidate 434f871

This checkpoint records original results from
[run 49418134247](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49418134247).
The PR head is `434f871de9c3c6f54036ac0fe4221cbccac7a4a2`; GitHub tested
synthetic merge `36ee0920b6d81bb4ca52d61db6fde5af58c5597f`, with identical
tree `27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe`. The source is frozen while
these jobs execute. Documentation is preserved separately from the candidate.

## Verified original results

| Lane | Original job/artifact | Actual result | Scope |
| --- | --- | --- | --- |
| API 37 browser-cloud | Job 152113752112, artifact 16822701862 | 38 methods: 30 pass, 0 fail, 8 explicit skips; runner complete | Exact source inventory, raw/JUnit equality, device metadata and immutable input receipt checks pass |

The new
`SessionStoreDeviceTest.rejectedSavesCannotReplaceAnAcceptedRetirementCheckpoint`
method passed on the actual API 37 emulator. Its two deterministic rejection
paths and real ciphertext reload assertions execute inside that method; this is
device evidence in addition to earlier source review and local compilation.
The eight assumptions remain explicit skips and are not counted as successful
device behavior. Separate upgrade and official-game requirements retain their
own acceptance conditions.

[The original-artifact manifest](browser-cloud/manifest.json) binds GitHub's
archive digest and the selected untouched raw runner, JUnit, source/APK receipt,
device and measurement files. [The review receipt](browser-cloud/review.json)
records the existing validator results. The full archive is retained in Actions
and the local checkpoint; no original failed or skipped records were rewritten.

## Expected inventory and remaining checks

[The source inventory](android-expected-inventory.json) and
[monitoring contract](android-native-monitoring-plan.json) were derived through
the existing inventory and lane partition code. Current totals are canonical
68, focused API 35 42, browser-cloud 38, isolation 7, localization 1,
network-profiles 13 and controls 9. Only the new retirement-checkpoint method
was added against the previous 48af candidate; no methods were removed.

Gaming acceptance still requires exactly three successful cases, eleven actual
PNG/XML pairs and the existing ordered physical actions: fullscreen 13,
resource-warning 4 and popup-return 5. Cache observation counts are inspected
from the current APK without changing those predicates. The five immutable APK
variants and all twelve Android qualification artifacts retain their source,
run, attempt, artifact digest, fixture and environment bindings.

Controls, canonical, API 35 and all isolated upgrades still need their own
completed original evidence. A successful shadow does not substitute for the
canonical suite, a skipped capability, signed production installation-over,
physical-device acceptance or the complete Preview/Stable release gates.
No release or production-Web pin changes are made by this checkpoint.
