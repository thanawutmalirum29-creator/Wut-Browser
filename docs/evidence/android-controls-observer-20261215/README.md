# Deferred-tab control observer diagnostic · 15 December 2026

The existing resource-warning test failed on PR 31 head `48af8cdf02594d14f102d06cc6fbf337635c1f7f`.
This checkpoint preserves the failure and prepares a bounded native observation. It does not
repair a product defect, qualify the candidate, or change the original assertion or deadline.

## Original evidence

- Run [49409267785](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785),
  attempt 1, [controls job 152083800788](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785/job/152083800788).
  Original artifact `16819140555` (`shadow-controls-1`) contains nine completed methods:
  eight pass, one fail, no skips. Its archive digest matches GitHub's supplied SHA-256.
- The failed method is
  `GamingControlsDeviceTest.resourceWarningCancellationAndAcceptanceUseTheVisibleControls`,
  at `Rendered control: request the deferred tab through the tab strip`.
  Its action and stale-observer-retry arrays are both empty.
- The original PNG shows both `Controls A` and `Controls B` fully inside the strip.
  The accompanying XML includes `Controls A`, `New tab`, and the toolbar but omits `Controls B`.
  The same owned page instance is visible in both; the PNG reads timer 189/frame 2325 while
  the XML reads timer 8/frame 45. This suggests stale observer data. It does not establish
  which layer failed to invalidate the nodes, or establish an accessibility fix.
- The API 35 and canonical API 37 lanes reported the same assertion. Their full evidence
  must retain its own artifact/source identity; this bundle copies only the controls originals.

[The manifest](original-manifest.json) records the complete ZIP's digest and the exact selected
members retained here. The complete 8 MB archive remains in Actions; APKs and broad logcat
were not copied into Git. Original failures remain failures.

## Diagnostic contract

After the original failure and its original screenshot/XML are recorded, the test performs
one before/after observation using Android's public
[`UiAutomation.clearCache()`](https://developer.android.com/reference/android/app/UiAutomation#clearCache()).
The downloaded official Android 36 platform's `data/api-versions.xml` marks this method as
added in API 34, which is the probe's availability guard. The probe records the unchanged
selector, native visible/clickable node data, screenshots, XML, selected tab, metadata and
resident-view counts. It performs no input, scroll, navigation or app mutation.

The original exception is always rethrown. Finding the node in this diagnostic cannot make
the failed test pass. The regular 45-second control lookup and 1,200-second instrumentation
wrapper are unchanged. Missing or failed diagnostics remain visible in the case report.

The isolated push-only workflow accepts only branch
`diagnostic/android-controls-cache-20261215`, uses the existing pinned actions and API 37
provider setup, and checks that all product source still matches the failing head. It runs
the original three-method controls class once on a fresh disposable emulator, preserving
the fullscreen/recreation and popup lead-in to the resource-warning case. It retains source/APK hashes and raw
results with read-only repository permission. It is not included in qualification reuse.

## Validation and next step

Shell syntax and actionlint validation pass. Kotlin compilation and the native diagnostic
execution are pending at this checkpoint. Review the actual before/after artifact before
choosing a product or observer correction; then run the unchanged full qualification gates
on the repaired candidate. No Stable release or production Web pin changes here.
