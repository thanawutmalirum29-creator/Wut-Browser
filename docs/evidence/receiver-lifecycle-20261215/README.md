# Receiver queue recovery · 15 December 2026

This continues PR 31 without changing Stable, the production Web pin or release
criteria. The implementation from `work/stream-followup-021` was adopted first.
Current source is `8935ba8b3b419568d3c53b02bcd340601a03f6b3`.

## What changed

The original PR candidate `48af8cdf02594d14f102d06cc6fbf337635c1f7f` could drain
queued earlier presses after an offline/online transition and delayed ACK.
Predecessor commits `180e2085ef5438c29b499904eb6ac8f5a7cd58e9` and
`5408410180cad854964baf788305298b245fa9cd` add an interruption generation,
discard unsent earlier actions and stop retrying an old gesture across that
generation. They retain the identity and bytes of already issued requests.

Independent review then reproduced another defect: a frame can report sequence
zero before a delayed down reaches the Host. If that down subsequently applies
but its ACK is lost, the predecessor discarded its pending hold information.
The later frame reporting sequence one could no longer trigger cleanup. The
original two capability-path failures are retained in
`raw/receiver-unknown-ack-result.json` and its exact-function probe.

The follow-up now:

- Owns possible issued keys and pointer holds before awaiting control results.
  Frame sequence numbers advance ordering only. Successful command results are
  required before clearing the corresponding possible holds.
- Retains a single release-only cleanup batch across an unknown outcome and
  retries its identical sequence and commands. It does not resend old presses,
  text, navigation or pointer motion after interruption.
- Handles a rejected cleanup reservation with fresh sequence reconciliation.
  The actual Host's sequence/digest gate rejects conflicting bodies. If a late
  old down has already reserved the observed sequence, cleanup receives 409,
  then follows fresh metadata with the next sequence. A negative cleanup ACK
  retains the unsuccessful holds. Accepted legacy key-ups are not applied twice
  merely because the response was lost.
- Pauses additional controls and navigation for an interrupted legacy pointer
  when no cancellation capability was declared. It keeps the same session,
  document and image stream available. No up, tap, click, new game or automatic
  stop is manufactured. The existing status overlay explains in Thai and
  English that the user can stop and reopen the tab to resume controls.
  A capability or sequence receipt alone cannot clear this pause. A verified
  successful supported cleanup or a known release ACK can clear it.

## Correction of the first review inference

The initial function-only probe called `status('Online')` unconditionally while
checking a healthy frame. The production poller already guards that call with
`if (state !== 'Online')`. Consequently the initial claim that an ordinary
healthy frame caused the predecessor to release a held key was not established.
QA identified this missing caller condition. The redundant proposed guard was
removed; the predecessor's valid frame transition is retained.

The initial probe and all three initial JSON outputs remain unchanged under
`raw`, including their original hashes. They are superseded analysis, not
evidence of a healthy-frame product regression. The corrected
[queue probe](receiver-queue-probe.mjs) extracts the actual frame transition as
well as the queue and status functions. Its results are:

| Runtime | Queued presses across reconnect | Healthy frames with the actual caller guard |
| --- | --- | --- |
| Original 48af8cd | Failed on current and legacy capability paths | Passed both |
| Predecessor 5408410 | Passed both | Passed both |
| Current 8935ba8 | Passed both | Passed both |

The separate late-intake/lost-ACK defect above remains independently reproduced;
the correction of the healthy-frame inference does not remove those failures.

## Executed verification and its scope

The new ordinary CI module
[`cloud/test/receiver-lifecycle.test.mjs`](../../../cloud/test/receiver-lifecycle.test.mjs)
executes the shipped receiver functions together with the actual
`cloud/control.mjs` sequence/digest gate. DOM effects and native application are
owned synthetic fixtures. This is protocol and queue evidence, not a browser
or physical input qualification.

The author executed **11/11 passed, zero skipped** on the current source:

- Current and legacy capability paths each cover a stale frame followed by a
  lost down ACK, lost cleanup ACK with identical retry bytes, negative cleanup
  ACK, pre-intake 409, and uninterrupted healthy frames.
- The legacy pointer case verifies blocked new key and pointer presses, no
  synthetic release, the reachable viewing state, and continued blocking after
  a capability and sequence receipt until the actual supported cleanup ACK.

QA independently executed the first ten protocol cases on the preceding
ownership-repair bytes. Its first result failed only because strict assertions
compared cross-realm object prototypes; the original output is retained.
Normalizing the observed JSON values left the predicate unchanged and produced
10/10 passes. The ordinary test module preserves those checks and adds the
pointer-containment case. QA then independently ran **11/11 passed, zero
skipped** against the final source and approved the frozen runtime and both
test files. Its separate final TAP and review receipt are retained under `raw`;
this approval still requires fresh browser and native CI.

The current Web source build and TypeScript check passed. Its offline shell is
`bee3969d800a0b3b990ce7cb`, with 16 exact local runtime files and 64 shell assets.
This does not establish deployment, a full browser-suite pass or native input
behavior. [receipt.json](receipt.json) binds current source, tests, lockfiles and
the retained raw outputs. Raw TAP logs retain their original whitespace.

Reproduce the local scope from the repository root with Node 24:

```bash
node --test --test-reporter=tap cloud/test/receiver-lifecycle.test.mjs
node docs/evidence/receiver-lifecycle-20261215/receiver-queue-probe.mjs app/src/main/assets/cloud/unified.js
npm --prefix web run build:source
```

## Required browser and release checks

The existing browser suite retains the predecessor's delayed-ACK, stale-input,
frozen-image and rejected-cleanup cases. Two additional cases check healthy
holds through ordinary frames on both capability paths. Another case requires
a real new snapshot, the same document and session, and no new controls while
an interrupted legacy pointer is paused.

Local browser attempts stopped during setup: the default binary was absent,
the system wrapper pointed to an absent binary, and the normal pinned
Playwright download returned HTTP 403. QA recovered Chromium 156.0.8078.149 from
a verified repository CI container, but the execution environment denied
`socket()` while starting it with `chromiumSandbox: true`. No test page or
browser scenario ran. Original outputs are preserved; no sandbox, certificate
or network restriction was bypassed.

The normal source-bound CI must execute the full browser suite with its normal
browser and sandbox:

```bash
node --test --test-reporter=tap cloud/test/receiver-capabilities.test.mjs
```

Android and independent 30/60-minute Preview gates remain required. These
protocol tests and the Web build do not replace browser/native verification,
installed PWA testing, physical hardware, carrier changes or real gameplay.
