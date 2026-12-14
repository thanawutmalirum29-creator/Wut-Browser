# Preview 0.2.1 follow-up regression evidence

These are original development regression receipts and logs for the repairs
discovered while candidate `34632d1` was being qualified. They preserve both the
failing controls and the successful local checks. Release qualification still
requires CI, artifact validation, exact-main checks, signing and install-over
verification for the final candidate through the existing pipeline.

`native-files.json` records the original workspace paths, byte sizes and SHA-256
of the copied native evidence. The receipts retain the source identities and
development state that existed when each check ran. In particular, an older
receipt's local commit or `pushed: false` is historical, not the current branch
status. See the newest section of `AI_HANDOFF.md` and PR #31 for current state.

## Native peer lifetimes

- Android's baseline extracted the unchanged outbound send/receive sequence
  and `SO_TIMEOUT` from `34632d1` into a callable helper. This is explicitly an
  equivalent-path regression, not an untouched-commit build. Its real loopback
  dripper exceeded the unchanged 5.5-second observation bound. The fixed four
  cases pass: continuous drip, fragmented authenticated response/request binding,
  blocked native write and invalid length rejection. The socket deadline is
  monotonic and closes the owned socket through the existing Okio timeout.
- Desktop's same five-case TCP harness produced two passes and three failures
  before correction. After correction the combined peer/transport/vault suite
  passed 14/14. It includes the real 20-second command path, one application of
  the command, identical encrypted-packet fallback and replay rejection. The
  late-delivery control delays the timer callback only; the TCP exchange and
  monotonic clock remain real.
- These deadlines apply per endpoint. Trying several addresses and then a relay
  can exceed the receiver's 24-second UI envelope; no global cancellation claim
  is made by these changes.
- The integrated native source also passed all 101 JVM tests (52 Core + 49 App)
  with zero failures, errors or skips. `android-unit.json` records the command,
  per-suite counts and unchanged Kotlin/build-configuration hashes. This was
  completed before the final shared-receiver asset integration, which has its
  own build and CI evidence.

## Desktop relay body bounds

The exact same native Response/ReadableStream harness produced 3 passes and
5 failures on the original unbounded body reader. The final combined suite
passes 22/22, including all eight relay cases. A non-author reviewer reran
8/8 and separately authenticated a response fragmented into reused one-byte
buffers interleaved with 65,598 empty chunks.

Only the fetch transport is mocked in this body-allocation suite. It does not
claim relay TLS or external-network qualification. Actual response bytes are
limited before copying into a single geometrically grown accumulator. The
reader accepts a valid exact-4-MiB authenticated response, cancels oversized
bodies with missing or dishonest length headers, releases its lock and preserves
the original error even when cleanup fails or its acknowledgement never resolves.
AEAD remains bound to the exact original request; plaintext and wrong-request
replies cannot authorize recovery.

The producer's safety ceiling is 8 MiB so the original negative control cannot
allocate indefinitely. The fixed reader cancels at 4 MiB plus the one 64-KiB
chunk that reveals overflow. This is a payload limit, not a claim that the whole
process or every simultaneous buffer uses at most 4 MiB.

## Receiver lifecycle and integrated builds

The [receiver bundle](receiver/README.md) preserves the final source-bound
Chromium 51/51, Firefox 28/28 and WebKit 28/28 gates, independent 12/12 and 6/6
reviews, and original failures. Its own digest inventory covers every included
file. The root independently checked the byte digests, TAP summaries and equality
of the author commit's patch with the integrated receiver files.

The final integrated Web build is shell `73c64f71aba5e421fce75e13` with 74 files.
`web-build.json` records the complete frozen distribution and source hashes.
`android-build.json` and `android-independent-verification.json` record the
completed debug builds, exact packaged receiver bytes, manifest/signature/fixture
checks and lint: zero errors/fatal issues, 71 warnings and one hint, matching the
previous offline issue inventory. `build-files.json` records their original
digests. No APK or signing key is committed in this evidence directory.

The three-engine receiver tests use real browser engines and owned HTTP fixtures;
they are not physical Android, installed iPad PWA, external TLS or gameplay
acceptance. The previous candidate's CI and timed reports retain their original
source binding. The changed shared receiver requires fresh candidate CI and
continuous Preview 30/60-minute evidence before the normal release pipeline.

Raw TAP and historical patch files intentionally retain their original bytes,
including whitespace and failed setup diagnostics.
