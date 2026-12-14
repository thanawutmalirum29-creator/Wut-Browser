# Cloud input qualification — 15 December 2026

This checkpoint preserves the failed original eight-stream result and reviews the previously written lease-timer repair. It does **not** qualify PR #31 for merge or release. Native browser checks could not start in this execution environment.

## Original failure and source binding

- [Run 49409267785](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785), attempt 1, job `152080292671`, artifact `16818345025` (`cloud-streams-8-0-1`). The original 2,457-byte ZIP is retained here; SHA-256 `cc3b60029b5f82b9fe1eeb0b422045848005f225b19e36055f9bd858bb228aec` matches GitHub's artifact digest.
- Tested merge `9c4943138fe23ad44732e45f5b5da7c77f3c5cf7`, tree `8b097947776609e5db86ff4c050826031d964758`, parents `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` and `48af8cdf02594d14f102d06cc6fbf337635c1f7f`. All 37 hashes from the original report match that Git object. See `cloud-smoke8-source-binding.json`.
- Chromium `158.0.8127.88` failed in `input stream 1`, at `cloud/test/multiscreen.mjs:191`, the unchanged exact command-sequence assertion. The preceding valid-control assertion had passed. No input trace or measurement checkpoint had completed.
- The old reporter did not retain the actual failing command sequence. The timer-boundary reproduction below is a concrete defect with the same possible assertion outcome, **not proof of the unrecorded original sequence**. The original failure remains a failure.

## Reviewed repair and actual-function regression

Predecessor source `ee8f3bf478a4bdacaa03c712b3285869ef8b12bd` was adopted without rewriting its three-file patch as local commit `1c39aed` on `fix/cloud-input-qualification`.

The player starts its five-second idle renewal interval at a native pointer/key down. Previously the interval phase came from session creation and could place a redundant keep inside a very short gesture. Host lease duration, keep interval, control numbering, retry bodies, native cleanup, and the strict eight-stream predicate remain unchanged. Failed trace reporting now retains bounded allowlisted event kinds, without key values, coordinates, typed content, credentials, or request bodies.

The same regression harness was run against the exact old player first: **1 test, 0 pass, 1 fail**, with `tap,key,keep,key,down,keep,move,up`. Original TAP and the harness bytes are retained. After adopting the existing repair, the phase regression plus the existing lease unit suite passed **11/11**, with no skips. Those execute shipped JavaScript functions with controlled timers and native-operation stubs; they do not establish real browser input behavior.

The new regression also requires three keep messages during an uninterrupted long hold. Existing direct and authenticated Gateway/Agent native tests remain unchanged and still require a legitimate hold beyond 16 seconds, bounded expiry during a control-only outage while real images continue, identical retry batches, and no duplicated native releases.

## Native execution limitation, retained without weakening checks

Earlier browser-cache entries pointed into a missing workspace, and the system Chromium wrapper had no executable. The existing project CI artifact `16817803270` supplied a legitimate browser without changing the host system. Its 377,795,442-byte ZIP SHA-256 is `4e504c3d46c4206213aa115e0f3ab6cd4d88d60c5966a12a926154d7878f56d9`; its image ID is `sha256:dd225a0208c05b6973d44ed6f37d5a52e3b8cc806e89e6dfa9032a43a7d01f33` and its source is the same tested merge above.

The extracted executable reports Chromium `156.0.8078.149`, distinct from the original Google Chrome CI browser. Only three required shared libraries were supplied from the same image through a process-scoped library path. File hashes and extraction records are retained; the large image and executable remain temporary workspace inputs.

Running both unchanged native lease tests with `chromiumSandbox: true` failed at browser startup: the execution platform denied the browser's process-singleton UNIX socket with `EPERM`. **2 tests failed setup; 0 native scenarios executed.** No sandbox or socket restriction was disabled. The redundant local eight-stream launch was not attempted with that same blocked prerequisite. `lease-native-repaired.tap.gz` preserves the complete failures; `lease-qualification-summary.json` distinguishes these from the 11 passing function/unit tests.

## Required next evidence

Run the reviewed source through native direct/Gateway lease checks and the unchanged eight-stream gate on an environment that permits browser processes, then the independent required 30/60-minute Preview lanes and all existing Android/Web/Desktop gates. Bind results to the actual new head, tested merge, source files, runner and attempt. Do not reuse this failed native setup as browser evidence, erase the original smoke failure, or move Stable v0.2.0 / production Web 0.3.5 on this checkpoint.

Raw TAP bytes are retained losslessly as gzip files. `original-log-encodings.json` records both raw and compressed hashes; decompress before reading or comparing them.
