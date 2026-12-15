# Authenticated recovery: original failure and exact cleanup trace

## Original result

Candidate `434f871de9c3c6f54036ac0fe4221cbccac7a4a2`, tested merge
`36ee0920b6d81bb4ca52d61db6fde5af58c5597f`, failed Cloud Play job
[152111469583 in run 49418134247](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49418134247/job/152111469583):
149 of 150 tests passed, with zero skips. The sole failure was the existing
`authenticated recovery never replays keyboard input or unnumbered navigation`
case, whose control-call count expected one and observed two. The unmodified
[original job log](original-cloud-play-job-152111469583.log) is retained.

The count alone did not identify the second command. An isolated diagnostic added
18 logging lines immediately before the original assertions. It changed no product
code, fixture behavior, acceptance predicate, per-case deadline, or sandbox setting.
Removing those logging lines reconstructs the original test byte-for-byte. Owned
fixture host, tab and token fields were redacted consistently; no live credentials
were logged.

## Native diagnostic

[Run 49419622019](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49419622019)
at `d5782a74433142615f31d882cd064bf98f3662c2` retained the same failure in actual
Google Chrome 158.0.8127.88 with Node 24.24.0. Original artifact `16822506899` has
SHA-256 `193fb9534baec3f3b845c75858f0425689de8a48546e08148b9e3a7391b5a32e`.
All eight source hashes and the actual tree are independently verified.

The exact assertion call snapshot contains:

| Request | Sequence | Commands | Owned fixture outcome |
| --- | --- | --- | --- |
| Initial control | 8 | `game/key/KeyA/down:true` | Its configured authenticated rejection occurs before fixture mutation. |
| Cleanup control | 8 | `game/key/KeyA/down:false` | The fixture accepts this numbered release and advances its sequence. |

There is one navigation attempt and one initial open. Host/tab/token bindings,
saved URL, score `137`, and allocation count `1` are retained. The only profile
difference is sequence `7` becoming `8`. The saved original TAP, parsed sanitized
trace, source receipt and GitHub metadata are under
[original-diagnostic-49419622019](original-diagnostic-49419622019/).

This runs the shipped receiver in a real browser at the original authenticated
worker-result fixture boundary. It does **not** prove remote native Host execution.
The [Host boundary review](authenticated-recovery-dispatch-boundary-review.json)
and [independent QA review](receiver-recovery-diagnostic-qa-review.json) keep that
limitation explicit. `recovering` does not provide a general wire-level
`executed:false` guarantee across mixed Host versions, operations, or an earlier
lost-ACK attempt. Existing possible-hold bookkeeping remains intact.

## Reviewed correction and focused native verification

Correction `a54b0f884ab614de4e2e4c4a08bfe2d4e1fdc12d` changes one test file only.
The count proxy is replaced by the exact two complete control requests above,
including sequence and capability binding. Duplicate presses, extra commands,
wrong sequences, or another capability fail that assertion. The one-navigation
and one-open assertions remain. Complete profile equality explicitly accounts for
sequence `8` in this one case; all other callers still require the original
sequence. Saved state, identity, URL, allocation and page-error checks stay strict.

The [independent source approval](peer-recovery-correction-independent-review.json)
binds test SHA-256 `f5d6a94d50383be23b248ff46915cc379c569deb9d23deb76fcb8038f86b71c1`.
Product bytes, owned fixture behavior, deadlines and sandbox settings are unchanged.
The entire peer recovery test file passed focused native verification in
[run 49420668675](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49420668675):
9/9 tests, zero failures/skips/cancellations, 7,939.52198 ms. The actual diagnostic
source is `d058944998b3b7a3ddd16469925e65a382f99765`, tree
`94837b48b7ab1b4d7f8c69e0ead5c454e52c3e18`; its test bytes exactly match the
reviewed correction and all eight source hashes are verified. Artifact `16823956462`
has SHA-256 `a36e6edb2022c6e7e0227eb3702ce2f23553b2da941ef724da847065468f7a66`.
The [originals and receipt](corrected-native-49420668675/) preserve the complete
per-case output and Chrome 158.0.8127.88 / Node 24.24.0 binding.
The [independent QA native review](peer-recovery-correction-native-independent-review.json)
also verifies the original ZIP, live producer identity, all source hashes and
the actual nine case results.

## Full unchanged Cloud test command

[Run 49421523766](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49421523766)
then ran the normal Cloud `npm test` command, including its unchanged concurrency
of three and normal CI environment, on isolated source
`5f006bbf345b52503273a9b317a197ee4500e2ce`, tree
`13fa0e9f0dda118108e9b4a7d98ec9f0a022b747`. All **150 of 150 tests passed**,
with zero failures, skips or cancellations, in 90,148.428271 ms. The reviewed
correction is byte-identical, all 38 recorded source hashes match Git, and all
31 tracked Cloud test files are present in the source inventory. Product bytes,
per-test browser sandbox policies and deadlines remain unchanged.

Original artifact `16823782691` has SHA-256
`e2ca266cc58d8439dc5f4c0ea56385f0c2c4c02fc3fb635d7303b9939401acd2`.
[The full original log, exit status, ZIP and source receipt](full-cloud-49421523766/)
are retained alongside the [independent QA review](cloud-correction-full-independent-review.json)
and [live API metadata](cloud-correction-full-live-api.json).

Both isolated checks retain `qualification:false`; their diagnostic workflow is
not part of the candidate correction. These are scoped native browser proofs, not
new release qualification. The 30/60-minute endurance runs are deferred to final
source qualification under the user's instruction; their final acceptance gates
remain unchanged. Full current-source qualification remains required.
The original failed outcomes above are never replaced by a later pass.
