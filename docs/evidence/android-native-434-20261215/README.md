# Fresh Android evidence for reviewed candidate 434f871

This checkpoint records original results from
[run 49418134247](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49418134247).
The PR head is `434f871de9c3c6f54036ac0fe4221cbccac7a4a2`; GitHub tested
synthetic merge `36ee0920b6d81bb4ca52d61db6fde5af58c5597f`, with identical
tree `27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe`. All ten Android jobs have
finished; documentation is preserved separately from the frozen candidate.

## Verified original results

| Lane | Original job/artifact | Actual result | Scope |
| --- | --- | --- | --- |
| API 37 browser-cloud | Job 152113752112, artifact 16822701862 | 38 methods: 30 pass, 0 fail, 8 explicit skips; runner complete | Exact source inventory, raw/JUnit equality, device metadata and immutable input receipt checks pass |
| API 37 canonical | Job 152113752145, artifact 16824327726 | 68 methods: 60 pass, 0 fail, 8 explicit skips; runner complete | Complete existing native release validators pass; all eight shadow results and provider/input bindings match |
| API 37 controls | Job 152113752180, artifact 16822317490 | 9/9 passed, zero skipped | Original physical control captures and unchanged Gaming/adaptive validators pass |
| API 37 isolation / localization / network-profiles | Artifacts 16824040826 / 16823980202 / 16825075351 | 7/7, 1/1 and 13/13 passed, zero skipped | Native profile/storage/operations/localized UI and all required owned network scenarios pass |
| API 37 three upgrade shadows | Artifacts 16825235863 / 16823836522 / 16823826696 | Nine phase raw reports passed | Native profile upgrade, published-source migration and same-source upgrade receipts validate |
| API 35 regression | Job 152113751834, artifact 16824596069 | 42 methods: 39 pass, one failure, two explicit skips | Original Thai profile-panel failure retained; no gate acceptance |

`canonical/review.json` records the unchanged complete native gate results and
canonical-versus-shadow comparison. `canonical/independent-review.json` independently
checks the actual nine GitHub artifact digests/sizes, every extracted member,
source/input bindings and the same unchanged validators. The five shadows form
exactly the same 68-method inventory and outcomes as canonical; upgrade phases
also pass. Native test completion and artifact upload preceded cancellation of
the remaining deferred endurance jobs. No Android job was interrupted.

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

Controls, canonical, API35 and all isolated upgrades now have their completed
original evidence reviewed. The unresolved API35 failure still blocks acceptance.
A successful shadow does not substitute for the canonical suite, a skipped
capability, signed production installation-over,
physical-device acceptance or the complete Preview/Stable release gates.
No release or production-Web pin changes are made by this checkpoint.

## Additional native outcomes retained 2026-12-15

The controls shadow on the same immutable input bundle completed **9/9 passed,
zero skipped**. The unchanged exact-source inventory, raw-to-JUnit comparison,
Gaming controls validator and adaptive validator all passed locally against the
original artifact. All three physical Gaming control cases now pass on API37;
their original action counts remain 13, 4 and 5. See
`controls/review.json`, `controls/originals-manifest.json` and the unmodified
native captures under `controls/originals/`.

The API35 regression remains **failed: 42 total, 39 passed, one failed, two
explicit skips**, with complete runner and no incomplete method. Re-parsing the
original raw statuses returns exit 1 and reproduces the saved JSON/XML exactly.
Its only failed method is
`ProfileLocalizationDeviceTest.englishAndThaiExplainProfilesAndCancelDestructiveActions`:
the Profiles sheet is absent after the final Thai `Go to tab` search swipe,
and `panelViewport` correctly observes zero matching visible scroll containers.
Both the original PNG and XML show the selected owned retained tab and document
without the sheet. The failure capture occurs before final restoration. The
last gesture uses the existing observed panel bounds and has `status=started`,
with no completed after-observation. This evidence does not establish why the
earlier lookup missed its target; it does not justify a cache or product fix.
The exact original assertion, trace, metadata, native captures and independent
QA review are under `api35/`.

The newly added rejected-save retirement method and all three Gaming controls
passed on this API35 run. Their individual successes do not erase the localization
failure. The complete API35 source inventory and both lane APK bindings match
the GitHub build bundle for merge `36ee0920b6d81bb4ca52d61db6fde5af58c5597f`,
tree `27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe`.

The user has deferred 30/60-minute endurance until final source qualification.
This checkpoint records existing native evidence only and does not authorize
another endurance run or claim release qualification.

