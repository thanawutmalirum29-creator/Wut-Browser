# Native control observation freshness

The candidate adds a public accessibility-cache refresh immediately before each
native `GamingControlsDeviceTest.observed()` query on API 34 and later. The test
then reacquires its nodes through the existing `UiDevice.findObjects(selector)`
call. A rendered node must still meet every existing visibility, app-package,
clickable-ancestor, uniqueness and enabled-state condition before input can be
sent. Refresh attempt counts and true/false results are included in each case's
evidence. A false result cannot supply a control; native observation still decides
the outcome, and exceptions still fail the test.

## Evidence for the observer correction

The original PR 31 head `48af8cdf02594d14f102d06cc6fbf337635c1f7f` failed the
deferred-tab lookup on controls, API 35 and canonical API 37 lanes. In the isolated
native diagnostic run
[49414361996](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49414361996),
the same failed lookup remained a failure. Only after preserving that failure,
a public cache clear exposed the already-visible `Controls B` node without
input or a change in selected tab, stored tab metadata, pending operations or
resident views. Both reviewed screenshots contain B; the cached XML omits it
and its old page counter, while the refreshed XML contains the native node and
current page counter. The original archive and selected evidence are bound in
[the diagnostic manifest](diagnostic-49414361996/manifest.json).

That first diagnostic used ordinary debug by mistake after expanding selection
to the full controls class. Its popup method failed the existing owned HTTPS
fixture assertion. The corrected fixture-enabled run `49415911793` is separate
evidence. It completed with fullscreen and owned HTTPS popup passing, then the
same original resource failure. The probe again exposed B after the cache clear
with unchanged metadata, zero inputs and an 848 ms observation interval. Its
verified originals and both independent reviews are retained in
[the corrected manifest](diagnostic-49415911793/manifest.json). Neither diagnostic
qualifies a release or changes its original failed assertion into a pass.

This correction addresses the demonstrated stale test observation. It does not
establish why the app, framework or cache missed invalidation. That distinction
also applies to fixture metadata added programmatically before the physical
control action. No accessibility event emission fix is claimed for the product.

## Scope and unchanged acceptance conditions

Only fifteen lines are added to the instrumentation class: a small policy/count
object, its evidence binding, and the guarded refresh before an observation.
The public [`UiAutomation.clearCache()`](https://developer.android.com/reference/android/app/UiAutomation#clearCache())
API clears the automation cache. The SDK 36 API inventory identifies API 34 as
its introduction. Earlier devices retain the original observation behavior;
no hidden API, reflection, app mutation or alternate input path is added.

Independent review verified the three complete test bodies, native predicate
and stale-retry block, `requireControl()`, physical `device.click()` path and
45-second wait loop are byte-identical to the failing baseline. The existing
five-stale-observation / five-second retry limit and 100 ms poll interval are
also unchanged. No stored `UiObject2` survives an observation or physical input.
The production app/core source, workflow, evidence validator and runner deadline
are unchanged by this commit. The original session, document identity, profile,
warning cancellation/acceptance and durable journal oracles remain mandatory.

Local compilation and independent source review are recorded with this change.
Fresh controls, API 35 and canonical qualification results on the integrated
candidate remain required; no native pass is asserted from local compilation.
