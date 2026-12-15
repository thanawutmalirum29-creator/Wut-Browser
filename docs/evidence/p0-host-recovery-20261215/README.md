# P0 Host authority and restart checkpoint

Source candidate: `27535ca5d1afe113319ba8272d876320495cef96`, based on frozen main `eefcbb041b2a285bc1145794867d6aa33c948ba8`. This is isolated development evidence. It does not change the released Preview or establish the cause of the owner's reported Windows Host `a6eabf`, session `6` connection failure.

## Verified problem and correction

The original Host recreated its WUT2 route and device grants whenever the listener restarted, while still-authorized browser sessions could be retained. The exact original peer source fails the saved-grant TCP reproduction at the recorded phase `same-consent listener restart with original saved grant`. The corrected listener retains an AES-GCM encrypted, consent-bound authority and rejects old invitations. Explicit owner stop/revocation removes this authority with guest data.

The first candidate, `7d5aee1`, incorrectly treated every frame as read-only. Independent QA reproduced accepted frame ciphertext dispatch twice across real encrypted reconstruction: a metadata frame can suspend capture, and an ordinary frame can resume it. The original failing probe and JSON are retained unchanged as `qa-original-peer-frame-replay-probe.*`.

`552bdac` fenced all stateful frames, keeping restored timestamp cutoffs separate from live concurrent packet ordering. `27535ca` makes one-second timestamp reservations durable before dispatch. Concurrent frames may share only a successfully committed reservation. Synchronous and asynchronous checkpoint failures cannot leave a usable in-memory reservation. Commands other than frames still reserve their exact nonce before dispatch; command bodies, typed text, invitation tickets and per-tab capabilities are absent from the authority checkpoint.

After restart, a fresh frame whose timestamp falls inside the saved reservation receives authenticated `recovering`; its capability and session remain intact. With a stable client clock, the additional reservation interval is at most the remaining second. A clock rollback can extend that conservative wait. New packet timestamps still obey the original ±120-second ingress rule, and authenticated `info` remains available. A valid encrypted checkpoint is not discarded merely because the Host clock moved backward.

## Writer lifetime

The daemon's lifetime lock alone cannot exclude an orphaned runtime after its parent dies. The new runtime lock is acquired by the actual worker before guest state is loaded or written and remains held until the OS process exits. A replacement cannot write a new revision while delayed old cleanup is still alive. The implementation never removes a competing or stale lock.

Supported crash-lock validation targets are Linux abstract Unix sockets and Windows named pipes. The existing non-Linux Unix filesystem-socket path can remain after forced termination, so this checkpoint makes no macOS crash-recovery claim.

## Actual results and limits

| Evidence | Actual result | Scope |
| --- | --- | --- |
| `peer-reservation-after.tap` | 11 passed, 0 failed, 0 skipped | Real authority/protocol/AES state; recording browser pool for dispatch assertions. Includes eight same-millisecond panes, out-of-order timestamps, per-device clocks, skew endpoints, rollback, persistence failures and restart boundaries. |
| `startup-tcp-after.tap`, `startup-tcp-final.tap` | 4 passed on prior `7d5aee1`, and 4 passed on final `27535ca` | Original three startup/consent cases plus real TCP/encrypted saved-grant restart. Browser execution and advertised interface metadata are explicitly stubbed. The original and final-source runs are separate. Neither is native browser or physical-device acceptance. |
| `runtime-lifetime-after-2.tap.gz` | 2 setup failures, 0 scenarios executed | The local executor denies IPC socket creation with `EPERM`. Actual child-process lock/cleanup/forced-exit assertions remain required on supported CI. |
| `restart-before.tap.gz` and `browser-provision.log` | Setup unavailable | Chromium executable absent; one standard pinned official CDN install returned Site Unavailable. No browser or network policy bypass was used. |
| `web-reconnect-independent.tap` | 4 passed, 0 failed, 0 skipped | Independent focused model for Web commit `b9fb120`; native receiver behavior remains a separate CI obligation. |

The separate real-browser fixture recreates `startHost`, real Chromium and TCP with the original grant/session/profile and four persistent stores. It performs two Host service lifetimes in one test process, not an OS worker-kill test. The separate runtime-lock fixture uses actual child processes, encrypted writes and forced exit, but no browser. Neither substitutes for the other.

## Bounded eight-stream storage measurement

The scripts use actual AES-GCM, `flush: true` file writes and atomic rename. The browser pool records dispatches; there is no rendering, TCP, physical-device or endurance benchmark claim. Synthetic valid nonce checkpoints deliberately probe two densities rather than pretending those entries are previously executed user commands.

| Nonce density | Before: 480 frames, full checkpoint per frame | After: 960 frames, reserved timestamps | After request p95 |
| --- | --- | --- | --- |
| 136 | 0.987 s, 480 durable writes | 1.984 s, 2 durable writes | 0.46 ms |
| 16,000 | 8.908 s, 480 durable writes | 1.998 s, 2 durable writes | 14.66 ms |

Both use eight paced 60-frame/s streams. The after run spans two reservation windows and asserts that every dispatched frame is already covered by an actual successful checkpoint. It does not increase the stored mutation nonce count. At 16,000 entries the final encrypted file is 656,315 bytes; the two after-run writes total 1,312,630 bytes. Near-cap schedule-lag p95 was 87.8 ms, so these bounded storage results do not establish full rendering latency or long-session performance. The original slow measurement, original script, corrected script and full measured distributions remain separate files.

## Remaining acceptance

1. Independent QA review/replay against the final frozen candidate.
2. Actual Linux/Windows child-process lifetime tests and real Chromium/TCP restart/profile tests in supported CI.
3. Combined Desktop/Web native checks, including the real owned-route outage/recovery fixture.
4. Authorized real Windows-to-Android network testing and the owner's version/diagnostic details. No endpoint, screenshot or exported log was available for the reported short Host/session identifiers.

No test deadline or acceptance criterion was relaxed. Initial dependency/provisioning failures and the temporary recording-pool sequence bug remain retained alongside their corrected runs. `receipt.json` binds source files and original evidence bytes; review approval or benchmark completion alone is not release acceptance.

Five original failed-run TAP files contain runner-generated trailing whitespace. They are stored losslessly as deterministic `.tap.gz` files so their original bytes remain intact without adding whitespace violations to source review. The receipt records both original and stored hashes; no failure text was edited.

Independent QA repeated the exact original frame replay on `27535ca`: the first dispatch is accepted, its restored replay is rejected, and only one dispatch occurs. QA also independently passed all 11 focused cases; its originals are retained here. The runtime lock protects writer exclusion, but a blocked orphan plus a dead daemon still waits for the actual old process to exit. The forced-exit fixture explicitly kills its owned child; production autonomous discovery/termination of such an orphan is not established by that test.
