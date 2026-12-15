# Authorized Desktop sessions survive a listener startup failure

## Confirmed defect and change

At candidate `48af8cdf02594d14f102d06cc6fbf337635c1f7f`, a real occupied TCP
port 49637 made `servePeers()` reject with `EADDRINUSE`. `startHost()` cleaned
up through `pool.stop()` with its default `forget: true`, deleting the saved
encrypted guest record and its Chromium profile despite unchanged owner consent.
[The original probe](original-probe.log) records one restored/closed browser,
one session reduced to zero, and the removed profile marker. Its assertion failed.

The startup catch now uses the same policy as `supervisor/runtime.cjs` shutdown:
forget guests only when `owner.store.intent() !== owner.revision`. Browser and
timer cleanup still completes before the original listener error propagates.
An unchanged authorized runtime can then retry using its existing encrypted
metadata and profile. Owner revocation or a different consent revision retains
the existing guest deletion policy. Explicit stop still defaults to forgetting.

## Deterministic regression evidence

`node --test desktop/host/test/startup-retention.test.mjs` runs three isolated
subprocess scenarios. The real consent store, AES persistence, session pool,
filesystem and native listener are exercised; only Chromium preflight/tab
execution is stubbed. The fixed port belongs to this test and is closed in
`finally`. No other test file starts the peer listener on that port. The browser
stub is confined to the child process and cannot affect real Chromium suites.

1. The same owner revision survives `EADDRINUSE`, reopens the AES file with its
   original exact session record and profile marker, retries after the blocking
   listener closes, and restores that record again. An explicit owner stop then
   removes the guest data while retaining machine identity and owner settings.
2. Consent withdrawn during restoration removes the old guest data and leaves
   owner intent disabled.
3. Consent changed to a fresh revision during restoration removes the old guest
   data without overwriting the new revision, owner settings or machine identity.

The consent hook executes synchronously inside `launchTab()` before its first
await and before `sessions()` returns the pool; these cases do not depend on
the relative timing of a later bind failure. `watch.cjs` terminates the current
worker and waits for its `close` event before starting a new revision. The old
pool therefore owns the old guests; the regression does not launch a second
pool concurrently against the same directory or claim that such unsupported
overlap is safe.

[The original regression run](regression-original.log) reports 2 pass / 1 fail;
[the fixed run](regression-fixed.log) reports 3 pass / 0 fail / 0 skips.
[The existing supervisor suite](supervisor.log) reports 7 pass / 0 fail / 0 skips.
[The receipt](receipt.json) records commands, source digests, runtime and logs.
An independent QA review and fresh execution on exact commit
`ad9795901286f2fe6de3c637bb19100ffae11aaa` also passed all three cases
with zero skips in 2,245.9 ms; [the raw TAP](desktop-startup-retention-independent.tap)
and [review receipt](desktop-startup-independent-review.json) are retained.
That run includes the explanatory synchronous-consent comment. No assertion,
test condition or deadline was changed between the author and QA runs.

These local tests do not prove native Chromium recovery or a retained WUT2
client grant after process restart. Existing native Desktop/Host gates remain
required on the integrated candidate before qualification. The separate startup
abort cleanup window remains under investigation; this fix changes only the
confirmed peer listener failure path. Stable releases are unchanged.
