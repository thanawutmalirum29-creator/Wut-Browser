# API35 profile panel diagnostic

Source-only diagnostic commit: `c913e931e47543b9074fe64a7933fef13eee9a14`,
based on PR31 head `434f871de9c3c6f54036ac0fe4221cbccac7a4a2`.
It is isolated to branch `diagnostic/api35-profile-panel-20261215` and does not
alter the candidate, product source, release validators or qualification policy.

Original failure: run `49418134247`, job `152113751834`, API35 artifact
`16824596069`, SHA-256
`82d58c4f745a41125b6a95ca75c83d6cd88a840994947123aa2bb670e60f60d7`.
The raw suite completed 42 cases: 39 passed, one failed, two explicitly skipped.
The failure PNG and XML agree that the Profiles sheet disappeared after a final
Thai `Go to tab` search swipe. Earlier lookup/layout timing is not determined by
the available originals. There is no cache or product root-cause claim.

This diagnostic adds only bounded observations around existing physical swipes:
up to 64 original panel XML/PNG pairs and 512 counts from the existing owner/action
selector results. It records the original hierarchy dump timestamp separately
from screenshot time. Every original selector, action, coordinate calculation,
assertion, retry/loop limit and deadline is retained byte-for-byte. Any original
failure is rethrown and the unchanged raw parser preserves a failing exit. No
cache reset, extra swipe, fallback selector or app state repair is performed.

The workflow uses the original API35 emulator configuration and fixture-enabled
build. The runner asserts the original exact system image SHA and WebView
124.0.6367.219; a mismatch fails setup. It selects the single original localized
profile method on an otherwise fresh app and records that preceding 42-case suite
state is absent. Additional screenshot and file I/O can affect timing. An isolated
pass therefore does not resolve the original sequence-dependent failure or
qualify a release. Generated BuildConfig bytes, tracked source files and APK
hashes are retained for subsequent independent artifact binding.

`compile.json` and `compile.log` record the successful fixture-enabled local
instrumentation compilation: 52 seconds, 34 executed tasks. Native execution was
not available locally. `independent-source-review.json` records QA's separate
source review and unchanged-source reconstruction. The original failure remains
preserved in the native evidence checkpoint commits `484ee84` and `a379f089`.

## Actual isolated result: not reproduced

Run `49422529639` used published diagnostic source
`b17a57103137cd2e9e30a2c31c48b67d9c00306f`, exactly the reviewed source tree.
Artifact `16825690041` has verified SHA-256
`4220f597925cf2e4951ec05ee1e9993028299ff0e5ae1691cf0fc33bc859bd19`.
The original selected method passed both languages: **one method passed, no
failures or skips**, with complete raw runner. The exact original API35 image
and WebView124 assertions passed. All 14 recorded source/generated/APK hashes
were checked: 13 against archived bytes, and the workflow against the fetched
actual remote Git object because the upload action excludes hidden `.github`
paths by default. The separate verified-remote-workflow copy is labelled
accordingly; it is not presented as an original archive member.

The method performed **zero swipes** and produced **zero panel diagnostic
snapshots**, with 42 native lookup-count records. It restored one original
profile, whereas the failing full API35 suite restored three. Its optional
capture collection consequently produced an unusable 1103-byte non-TAR stream
because no diagnostic directory existed. Those bytes are preserved, not
misrepresented as a successful screenshot capture. The ordinary test's native
captures and raw outcome remain valid for their isolated scope.

This is a non-reproduction. It does not explain the earlier miss, prove a cache
cause, validate a scrolling repair, replace the failed 42-case source result,
or qualify a release. The preceding full-suite profile/journal/UI state and
additional rendering load were not replayed. See the original result and
hash-bound review under `run-49422529639/`.
