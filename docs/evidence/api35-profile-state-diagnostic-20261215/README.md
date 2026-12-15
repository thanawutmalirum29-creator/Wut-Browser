# API35 original-method state prelude diagnostic

Source-only local commits `d75c5ce5` and `e1f478be37e769b83a0ef84127810968111d3a8a`
produce tree `9fd6efd6a03a008aad73505407d38ec576242513`. Root published that exact
tree as `179de6bf4990681929c065c2fc6a37a06c85723f` on
`diagnostic/api35-profile-state-20261215`; native run `49424709129` completed.
The previous isolated diagnostic and its non-reproduction remain unchanged on
their original branch. No diagnostic source is part of the candidate.

The isolated method passed without any swipe, restoring one original profile;
the real API35 failure followed a longer native sequence and restored three.
This followup executes four existing methods once, in a single instrumentation
invocation with no process reset between them. It adds no fabricated profile,
journal, native outcome or timing result.

| Position in the original raw 42-case sequence | Original method | State contribution |
| --- | --- | --- |
| 2 | `BrowserDeviceTest.sameProfileSharesStorageAndDifferentProfilesIsolateStorage` | Creates real Test A/B native profiles, verifies storage isolation, and requests their actual deletion |
| 29 | `NetworkDeviceTest.isolatedProfileStoresAndWebViewsSurviveBothRouteChanges` | Runs the actual fixture/TLS/route setup and retains Default plus Owned route A/B profiles |
| 30 | `LocalizationDeviceTest.persistedEnglishAndThaiRenderTheMenuAndNetworkExplanations` | Runs both original localized UI paths and restores the preceding snapshot |
| 31 | `ProfileLocalizationDeviceTest.englishAndThaiExplainProfilesAndCancelDestructiveActions` | Exercises the original retained-profile UI, with the previously reviewed bounded observations |

`original-execution-order.json` derives those positions from the original raw
status-code1 records, not from an alphabetized selector file. Independent Web
review also checked the pinned Android runner's class-order implementation.
The actual new raw start order and JUnit completion order must both match these
four methods. The first three must actually pass, and the target cannot be
skipped; a target assertion failure keeps the original failing parser exit.
The independent checker probe preserves the initial skip-gap result and the
corrected six-case validation results. These are checks of the diagnostic
wrapper, not new native Android results.

The three prelude test sources are byte-identical to candidate434. The Profile
test contains only 77 inserted observation lines compared with434: the previous
65 bounded-observation lines plus 12 lines recording its already-loaded original
snapshot's profile IDs/names, tab/profile ownership, retired IDs and operation
metadata. It performs no additional store load, write or barrier. Original
selectors, gestures, coordinate calculations, assertions, loop limits and
deadlines are unchanged. Product sources remain unchanged.

The real warm store preserves authorized retired IDs when an ordinary snapshot
is saved; engine startup reconciles those recorded native profiles and may
retain pending journal entries after provider refusal. The selected methods
exercise that existing path directly. Omitted methods still affect native
profile population, repeated startup reconciliation, rendering and timing.
Neither the same profile count nor a four-case pass establishes equivalence to
the complete 42-case sequence. Initial metadata is recorded to inspect the
actual state reached. No product or observer root cause is asserted in advance.

The exact original API35 image digest, WebView124, fixture flag, emulator settings,
1200-second runner budget and 35-minute job budget remain. The source manifest
adds all three prelude test hashes. The bounded artifact directory now explicitly
includes its reviewed `.github` workflow copy, and a missing capture directory
is recorded as absent rather than emitted as an invalid TAR. No extra UI input,
cache clearing, selector fallback or assertion relaxation was introduced.

`compile.json` and `compile.log` retain the successful required Kotlin compilation:
54 seconds, 34 executed tasks. QA and Web independently approved the exact final
source, with hash-bound receipts in this folder. This diagnostic does not qualify
a release or replace the original API35 failure.

## Actual native observations

All four methods passed without skips, in the exact original start and completion
order. Artifact `16827525712` has verified SHA-256
`718d7a693d7e418096eb1e469fc1e9af78483c4460be29476b747feb4fb64dd7`.
All 17 recorded source/generated/APK hashes were checked against original archived
bytes; 13 tracked sources also match the fetched actual Git object. The original
API35 image digest and WebView124 remained unchanged.

The target started with Default, Owned route A and Owned route B, three tabs,
and two genuinely retired IDs whose real operations were DELETE/PENDING_RESTART
with nativeComplete=false. This reaches the intended retained-profile/journal
shape through the original methods. The original full suite did not retain an
equivalent complete initial snapshot, so profile counts and source provenance
are not presented as proof of complete runtime or timing equivalence.

English performed 12 swipes and Thai three, with 30 before/after XML/PNG pairs and
53 native lookup-count records. Those captures added 127–251ms each, median138ms,
4492ms total; this can affect timing and may hide the final original dismissal.

The first English `Go to tab` lookup observed the owned name but no matching
action at elapsedRealtime258993ms. The **existing viewport dump** at259073ms,
80ms later and before the extra screenshot/file capture, includes the exact
owned card and its visible action. The action's enabled clickable ancestor is
`[85,923][298,1049]`, wholly inside panel `[53,333][1027,1857]`. The actual
`00-en-before.png` independently shows both the owned header and its `Go to tab`
button. Default has a separate button with the same text, so ownership cannot be
replaced with a global text selector. The helper made no new lookup after this
newer viewport observation and proceeded through six DOWN and three UP search
swipes. It eventually found the original owned target again.

This establishes an observation-to-gesture gap: the target can become available
after the prior lookup and before the helper moves the panel. It does not
distinguish ordinary recomposition from persistent accessibility-cache staleness,
and does not reproduce the original full-suite fourth-UP dismissal. The narrow
candidate correction therefore rechecks the **same original find predicate**
immediately after `before = panelViewport(...)`, before a swipe, preserving all
ownership, visibility, coordinate, assertion and deadline requirements. That
correction is separate source commit `3bbd5770` based directly on candidate434;
diagnostic logging is not carried into the candidate. Fresh full short CI remains
required for the corrected combined source.

`run-49424709129/` retains the original raw outcomes, exact order, metadata,
all 30 capture pairs, source/hash review and independent QA review. The original
434 API35 failure remains retained in the separate native evidence checkpoint.
