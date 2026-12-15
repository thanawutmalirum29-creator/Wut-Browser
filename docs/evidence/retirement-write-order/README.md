# Session retirement write ordering: repair and preserved failed qualification

**The source repair is reviewed and committed locally; fresh Android device qualification is pending.** This checkpoint preserves the two API35 failures and the separate incomplete canonical run. It does not change their result, increase deadlines, change UI selectors, or establish the original swallowed storage exception.

## Source and ownership

| Item | Exact identity |
| --- | --- |
| Source repair | `77b471c162ad46db913298f427d332a6d3345dd6` |
| Source repair tree | `f81f71f83141246b80ec39532df81798b6993992` |
| Author branch | `work/retirement-write-order-20261215` |
| Failed candidate / repair parent | `bc3960a2084a55c8ece19bce98538d1b87dd790c` |
| Actual failed CI checkout | `5d59d7d09358bd045e29fcc65f8afcc21edab477` |
| Failed checkout tree | `cabb257a0b6f954508b7eedae4782f38c24413ca` |
| Merge parents | Main `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`, candidate `bc3960a2084a55c8ece19bce98538d1b87dd790c` |
| Workflow run | [49393004573, attempt 1](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49393004573) |

The source commit changes only `ProfileRetirements.kt`, `ProfileRetirementsTest.kt`, `SessionStore.kt`, and `SessionStoreDeviceTest.kt`. This evidence commit follows it and changes no executable source. Root owns publication, integration, the separate canonical duration investigation, and the next exact-source CI decision. No merge or release is authorized by the results in this directory.

## Preserved device failures

### API35: complete runner, two failed methods

Job `152026052978` completed with **40 methods: 36 passed, 2 failed, 2 allowed unsupported-profile skips**. The raw stream is complete and matches the original XML and selected source inventory. The provider was `com.google.android.webview 124.0.6367.219`, on API35 Google APIs x86_64 image revision 9.

The failures are `GamingControlsDeviceTest.fullscreenPickerRepeatsUntilRememberedAndSurvivesActivityRecreation` (`Rendered control: enter fullscreen for first choice`) and `popupReturnControlAndExternalSignInExplanationPreserveTheOpener` (`Rendered control: open the native menu`). Both exhausted their existing 45-second control lookup budget. Their exact failure PNGs show visible toolbar icons, while the paired accessibility XML omits the required descriptions and has different parent/child bounds. Earlier captures contain the application's secure-session-save-error Snackbar. The original generic save catch did not record the exception type or stack.

This proves a real reported storage error and failed UI assertions. It does **not** prove which original write threw or the platform accessibility mechanism. All fifteen Store methods in that original run passed, including the then-new cold-save and malformed-reference controls. Their separate fixture directories do not establish a direct shared-error leak. The unchanged release validator rejected the lane.

See [original verification](original/api35/api35-failure-verification.json), [chronology](original/api35/api35-failure-chronology.json), [independent review](original/api35/api35-storage-accessibility-independent-review.json), and [raw instrumentation](original/api35/raw/instrumentation-raw.txt). The earlier chronology still says the independent reproduction was pending: it is preserved unchanged as a time-specific observation; the completed reproduction below supplies the later finding.

### Canonical API37: incomplete at the existing 1200-second boundary

Job `152026053497` ended with exit 124 in `full-suite`, before any canonical upgrade stage. Its raw runner contains **32 completed passing methods, zero completed failures/skips, and one incomplete method**: `NetworkDeviceTest.failedHttpSubresourceRetainsThePageAndSanitizesItsIssue`. It does not contain a completed runner summary. The synthetic runner error in XML is not an additional test pass. Device activity continued during failure collection, but those later logcat completions are excluded from the qualifying raw inventory.

The API37 provider was `145.0.7632.218`, image revision 8. Root independently repeated the original archive/source/input checks and the unchanged validator rejection. See [canonical verification](original/canonical/canonical-failure-verification.json), [independent repeat](original/canonical/root-repeat/canonical-failure-verification.json), and [raw instrumentation](original/canonical/raw/instrumentation-raw.txt).

The [matched-method comparison](timing/original-method-comparison.json) finds the same 32 completed methods took 707.189 seconds in the earlier e7 run and 1179.292 seconds in bc. The [source/resource comparison](timing/source-resource-comparison.json) preserves the matching relevant fixture/provider inputs and the limits of guest process measurements. Host CPU provenance is absent. This is a measured slowdown, not proof of an infrastructure-only cause; the ordering repair is not claimed to solve the whole-suite cutoff.

## Independently reproduced source defect

The [exact-source Kotlin probe](reproduction/LedgerInterleaving.kt) was compiled against all ten original pure Core files from the actual failed checkout. Sequential acceptance and writing of deletion A followed by deletion B succeeds. Accepting A, accepting B, then asking the original ledger to revalidate the already-owned A checkpoint throws `IllegalArgumentException: Retired profile still has active references`; the later B checkpoint remains valid.

The original pre-queue capture updated one global retirement set. A later accepted deletion of B therefore invalidated an older already-owned snapshot that still legitimately referred to B. Public Store read/flush barriers make that ordering reachable without guaranteed coalescing. The [execution receipt](reproduction/execution.json) binds all ten source hashes and the actual compiler/run output. This is a pure Core scheduling reproduction, not a direct observation of the swallowed CI exception, Keystore, or UI behavior.

## Repair boundaries

| Boundary | Behavior in the reviewed source |
| --- | --- |
| New submission | Validate against accepted retirement IDs; a later caller cannot restore an already accepted retired identity. |
| Already-owned ordered write | Merge only authenticated or successfully committed predecessors; a future accepted request cannot invalidate this older checkpoint. |
| Atomic success | Publish committed retirement authority only after encrypted atomic writing succeeds. |
| Failed encode/write | Do not publish committed authority; retain genuine failure markers and diagnostic signaling. |
| Cold first write | Authenticate disk authority before accepting new IDs; serialize cold submissions without coalescing until their work finishes. |
| Cold-to-warm transition | A guarded pending count prevents warm admission from overtaking cold predecessors. The admission lock does not cover disk I/O. |
| Legacy pending-deletion writer | Use the same prepare/write/commit sequence. |

Schema3 serialization, encryption, exact-ID native retirement, completed CLEAR non-repetition, profile identity reservation, existing read barriers, and test deadlines remain in force. No Gaming selector or accessibility-cache workaround is introduced. The complete [design and limits](repair/design-and-scope.json) and [source patch](repair/candidate.patch) are retained.

## Validation of the repair

| Evidence | Actual result and scope |
| --- | --- |
| Full JVM run | **119 passed**: Core 66 + App 53; zero failures, errors or skips. |
| Independent focused execution | **14 passed** retirement cases; zero failures, errors or skips. |
| Instrumentation compilation | Passed; six compiled Store fixture class hashes retained. |
| Device source inventory | 67 methods; API35 planned selection 41. These are inventory/compile counts, not device passes. |
| Source integrity | Four final source hashes identical before and after both executions and at commit. |
| Device execution on repaired source | None performed locally; fresh exact-source CI remains required. |

The new device regression uses a test-owned, bounded encoder latch and public Store APIs. It submits deletion A, flush/read barriers, then deletion B and requires both durable checkpoints, preserved unrelated metadata, and no false storage error. The extended cold-save case rejects a proposal conflicting with authenticated retired B before it can reserve unrelated C; a legitimate active C save then succeeds. The genuine failure signal remains. Existing corruption, migration, identity, ownership, and CLEAR tests are retained.

See [author receipt](repair/jvm-compile-receipt.json), [original log](repair/jvm-and-instrumentation.log), all 17 original XMLs under `repair/xml/`, [independent execution](repair/independent-core/execution.json), [independent review](repair/independent-ordering-review.json), and [source checkpoint](repair/checkpoint.json). No APK signing, physical device, provider deletion, or release qualification is inferred from JVM tests and compilation.

## Original archive retention and bundle integrity

| Original artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| API35 `16810814777` | 12,260,143 | `ca18bbae870b827c8a8bb10930d7aad15fea47818b2f70bf1c724449679bbce2` |
| Canonical `16811373429` | 16,191,703 | `3362b6d9558149794e86eedf420f6c0aabf8d2c427afcf08d2d5038efad67275` |

Both full original ZIPs remain in the workspace and GitHub Actions, subject to the Actions expiry recorded in their unchanged metadata. This Git bundle commits 40 selected exact members, including both API35 failure PNG/XML pairs, earlier error-bearing hierarchies, raw instrumentation/XML/summary, provider/image/input receipts, and the canonical final failure capture. It does not duplicate the full 28,451,846 archive bytes, APK binaries, or large raw logcat streams. The original decoded job-log and logcat hashes remain in their receipts; selected observations retain original line numbers. The canonical final PNG is retained as a collection-time artifact, not as proof of the incomplete method's cause.

[manifest.json](manifest.json) records every bundled file's SHA-256, byte count, copy origin, and each selected member's exact archive identity, path and CRC. Copied original receipts are never rewritten to remove old status or local provenance paths. Original validator wrapper files are retained for provenance and contain their execution-workspace paths; they are not a replacement release gate.

## Next actions

1. Root integrates the independently reviewed source and this separate evidence commit, preserving the failed bc originals and other ongoing runs.
2. Bind the next actual PR merge object, source tree, planner decision, APK bundle and signer inputs before accepting any new CI results.
3. Run the unchanged required API35, canonical, primary and upgrade gates on the new source. Confirm the new Store ordering method actually executes, and retain all existing Gaming assertions and timeout budgets.
4. Continue the separate canonical duration/readiness investigation. Neither isolated passing shards nor this local repair substitutes for a completed canonical run.
5. Keep merge/release blocked until all required reviewed-source gates, including separately owned Host work, complete under the existing policy.
