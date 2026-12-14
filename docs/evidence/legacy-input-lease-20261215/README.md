# Legacy Snapshot input lifetime repair

This isolated checkpoint fixes a proven held-input problem while preserving the original failure and the local test failures. The source commit is `fb8914d122852b479fe0e1b43c2fd1fa5ac3e342`, tree `bd7ffd8dffefec2d834086e4b0a916d684a4e64c`, based on candidate `bc3960a2084a55c8ece19bce98538d1b87dd790c`. It has not qualified a release or advanced main/PR31.

## Original failure

The actual legacy player, Host, Snapshot launcher and native Chromium input retained ArrowRight during a **125,308.987 ms** control-only outage while **121 real WebP images** continued. The local player had already removed the key from its held map. Its control lane retried the same keyup batch **35 times** and one native keyup arrived after recovery. Root independently recomputed source hashes, event ordering and frame counts.

The original script, observation and reviews are already durable in [checkpoint3489549](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/348954961da6e7ebfd9f5771e5e22d8a49908b6f/docs/evidence/qualification-bc3960a-progress). That original ZIP and its manifests remain authoritative; they are not reconstructed here. This was a product reproduction on owned loopback endpoints, separate from the benchmark's fake-Host input observations.

## Changes and compatibility

The Host serializes native input and cleanup and expires its held-input lease after 15 seconds without a valid renewal. Frame reads continue to preserve the session without renewing the input lease. The timer starts before awaiting a native down; a late native completion does not receive a fresh lease. Generation checks protect a newer accepted renewal from stale queued expiry. Late keyup/pointerup after ordinary expiry acknowledges the original command without injecting another native release.

Fifteen seconds is the expiry decision, **not a guaranteed deadline for a native operation to finish**. Cleanup waits behind an in-flight native command. If a native release fails, cleanup attempts all owned controls, rejects the release and closes the owned page. Stop also closes the browser and cancels the lease. A never-settling native input operation is still a limitation; this patch adds no new general native-operation watchdog.

Only a controller explicitly declaring `onControl(apply, { inputLeaseMs: 15000 })` advertises the capability. It is included in initial, duplicate Snapshot and resumed session responses. The actual browser Agent propagates this exact value through its authenticated open result and Gateway; old/custom adapters retain their boolean open response and no claim. The new player sends one bounded pending keep every five seconds only for negotiated active visible held input. It preserves user command order and immutable retry sequence, and does not turn keep responses into user ACK latency, keyboard focus or dirty-image requests.

Update the bundled player, Host, Agent and Gateway together. Older clients ignore the new field and cannot maintain a completely stationary hold beyond the new Host lease unless they send another valid game control. No wire version or existing command format changes; no Desktop or Kotlin logic changed.

## Actual validation

| Execution | Result | Original receipt |
| --- | --- | --- |
| Complete unchanged `npm test` | **124 tests: 122 pass, 2 fail, 0 skipped/cancelled**, 88.676 s | [full command](raw/full-cloud-execution.json), [raw log](raw/full-cloud.log) |
| New lease cases within that complete command | **12/12 pass**: ten interface/protocol cases and two real native paths | [summary](summary.json) |
| Identical final expiry regressions against original bc runtime | **0 pass, 3 expected fail**; missing expiry, delayed native completion and replay do not release | [original negative](raw/before-final-expiry-execution.json) |
| Existing media failures against original bc runtime | **0 pass, 2 fail** with the same unsupported tab-capture path | [original media diagnostic](raw/original-media-failures-execution.json) |
| Independent reviewer execution | **10/10 pass**, no skips/cancellations, exact runtime/test hashes | [independent execution](raw/independent-unit-final-reconciled-review.json) |
| Independent source and raw native proof review | Approved, including Agent propagation and final documentation precision | [independent review](raw/independent-native-evidence-review.json) |

Both real paths used sandboxed Chrome151 and the actual Orbit page. In the separate targeted direct and Agent executions, a native key and stationary mouse drag remained held beyond 16 seconds with three accepted keep batches; each later control-only503 outage allowed thirteen real images while the Host released both inputs at approximately 15 seconds from the last keep. The complete final command repeated both native cases and observed **thirteen images for direct Snapshot and twelve for the Agent path**, as recorded separately in `summary.json`. In all these executions, each path preserved the same session, retried the unchanged sequence seven times, produced exactly one native up per hold, and injected no duplicate event after late release acknowledgement. Releasing all local input stopped heartbeat requests, and stopping the session cleared its player timer and closed its browser. The Agent case used authenticated HTTP polling through the real Gateway and Agent runtime, with one remote open and one retained remote session.

The two failed full-suite cases are `publisher.test.mjs`'s real sender recovery and `stream.test.mjs`'s audio isolation. Their real `getDisplayMedia` tab capture raises `NotSupportedError` in the local headless shell; stream startup consequently returns503. Both fail before testing lease input, and the same unchanged tests reproduce on the original runtime. **The complete local suite remains failed.** No sandbox flag, assertion, timeout, runner gate or CI result was relaxed. Fresh CI using the normal full Chrome environment is still required before merge/release.

## Preserved intermediate results

All raw files retain their original bytes, including twelve whitespace-only diff-marker rows in the two original failing expiry TAP logs; see [preservation record](raw-whitespace-preservation.json). The first native receipt predates the release-failure correction and is historical; the complete final command binds the final runtime. The independent release-failure probe stopped at its source hash guard before execution and is a setup-only result. The independent unit runner initially parsed spec output as TAP; the original successful process log and failed parser receipt remain, and the reconciled receipt parses that same log without rerunning tests. Old and clarified README hashes are both retained.

`source-checkpoint.json` and `final-document-binding.json` identify the committed source. `full-cloud-source-before.json` binds 66 local test/runtime inputs. The manifest covers every retained file below; relative raw paths are portable, while original execution receipts preserve their actual absolute working paths. Baseline `Wut-Browser-host` was independently checked unchanged for all seven runtime files.

## Next boundary

Root must integrate this reviewed source with the separate Android API35 repair, build shared Web/Android assets, and obtain required exact-source CI and original artifacts. Existing bc30/60 reports have different Cloud/player hashes and remain historical. Current version numbers and Stable pins are unchanged. No release, external infrastructure, account operation, physical-device proof or production external-game claim is created by this checkpoint.
