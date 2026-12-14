# Rejected saves must preserve accepted retirement checkpoints

Source: [f3f9640](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f3f96403be0c5d1ab5c1bed5164801b5fa80cd2a), tree `9beee32ee9256c6327a566c76af942b937081ac7`, parent `48af8cdf02594d14f102d06cc6fbf337635c1f7f`. Runtime changes are limited to two error-enqueue sites in SessionStore. The existing encryption, schema, permanent retirement IDs, accepted/committed ledger and native deletion policy are unchanged.

## Defect and fix

Code review found that a malformed save or a stale warm proposal queues its rejection under the same coalescing `session` key as a valid pending save. If another write is executing, the error callback can replace an already accepted retirement checkpoint before that checkpoint reaches disk. An error callback carries no snapshot and must not participate in snapshot coalescing.

Both rejection paths now use the existing ordered, noncoalescing queue barrier. The accepted write reaches disk first; the later rejection still sets the real failed-write marker and reports its error. Subsequent valid saves remain able to recover, and cannot coalesce backwards across the error. Cold authenticated admission ordering and real I/O errors remain unchanged.

## Verification and limits

The new `SessionStoreDeviceTest.rejectedSavesCannotReplaceAnAcceptedRetirementCheckpoint` has separate malformed and warm-stale cases. A latch holds the real encoder while the test submits an accepted deletion and then a rejection, without an intervening flush/read. A fresh directory and worker authenticate a copy of the real ciphertext; they must retain the exact deletion, its operation and unrelated profile metadata. Rejected data must grant no unrelated deletion authority. The original failure flag remains observable until a later valid write succeeds.

Independent source reviews by `qa_security` and `host_android` approved the two runtime changes and the deterministic test. The retry compiled all 68 instrumentation methods and passed 119 JVM tests (Core 66 + App 53, zero failures/errors/skips); the new method has not run on a device. Do not call it a device pass or a reproduced native failure yet. The first local Gradle attempt ran zero tests because another build held the shared cache journal; preserve that setup failure separately from product results. The retry used OpenJDK 21.0.2, Gradle 8.13 and Android 36; 41 tasks executed in 1m23s. Original 17 JUnit XMLs and both build logs are retained here with a local validation receipt. The unchanged Python release/CI logic suite passed 70/70.

The combined source still requires compile, JVM, API 35/37, canonical, shard and upgrade qualification through the existing workflows. This change is not a release and does not provide physical-device or production-signed upgrade evidence.
