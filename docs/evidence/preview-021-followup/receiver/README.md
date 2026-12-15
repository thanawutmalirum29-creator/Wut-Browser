# Receiver follow-up evidence for Preview 021

This bundle qualifies the isolated receiver changes in capability commit `56c85e5514661381ca9d6d730c6869b480248c6d` and refit commit `92b49f5ffe3f05ec8b998ed0366c1a02b13aafa1` on base `34632d163cc667b603d08205411579e9e3a92f0e`. The tested product files were frozen before execution and are byte-identical to the committed files. The complete resulting Git tree is `e66d2447a223d7c848e4ece8a5170e4b333e433e`.

Fresh integrated builds and CI remain a separate requirement. Earlier evidence for 34632 must not be attributed to these changed product bytes.

## Results

| Gate | Actual engine | Result |
| --- | --- | --- |
| Receiver plus existing recovery/budget/network controls | Chromium 151.0.7922.34 | 51 passed |
| Receiver capabilities and lifecycle | Firefox 153.0 | 28 passed |
| Receiver capabilities and lifecycle | WebKit 26.5 | 28 passed |
| Independent lifecycle review | Chromium 151.0.7922.34 | 12 passed |
| Independent ownership review | Chromium 151.0.7922.34 | 6 passed |
| Exact original 34632, same final harness | Chromium 151.0.7922.34 | All 4 expected negative controls failed |

All final positive gates have zero failures, cancellations or skips. `receipt.json` binds the raw TAPs, reviews and five source hashes. Node test counts include nested subtests; the raw TAP summaries are authoritative. Chromium explicitly retains its sandbox. Native paint assertions retain the original 5-second timeout.

## Behavior covered

The controls show supported capture heights and snapshot cadence based on strictly typed Host capabilities while retaining requested settings for a future upgrade. Legacy Hosts expose conservative choices with an explicit unknown-limit notice. Capture settings do not change the website viewport or session identity.

A manual Refresh or Sharp once interrupted by Auto Fit receives one newly admitted image. The discarded reply still pays its full byte debt, and no periodic forced-image loop follows. The actual Chromium/WebKit cases charged 2,894 JSON bytes over two admissions; Firefox's native JPEG encoder produced 4,082 bytes over two admissions. Those values are observations of this owned fixture, not bandwidth benchmarks.

The lifecycle tests cover delayed native Web Lock admission and settlement, both directions of a newer Refresh/Sharp gesture, unconsumed and requeued cancellation, Freeze/close/hide/settings/input/navigation, older input ACKs, deferred quality changes, and two queued navigation actions. Navigation gates image admission until all previously queued actions finish. Each original navigation/key transition is sent exactly once. Explicitly configured hidden change probing still receives changed images without painting the hidden pane; default hidden suspension remains.

## Preserved failure evidence

`final-original34632-negative.tap` uses the exact final test harness against untouched original product files. It fails the unsupported 1080p choice on a 720p Host, held manual Refresh across Auto Fit, held Sharp once across Auto Fit, and the native-lock stale-admission wake.

`fresh-intent-before-final.log` preserves two 5-second failures from an intermediate refit implementation: a delayed older admission stole a newer Refresh or Sharp request. Its source hashes are recorded in `fresh-intent-before-sources.json`. Apply `fresh-intent-before.patch` to capability commit `56c85e5514661381ca9d6d730c6869b480248c6d` to reconstruct those exact three source files; patch applicability was checked before the final commit. The snapshot directory recorded in the original receipt was scratch-only; this patch is its durable reconstruction.

`pending-lifecycle-before.log` preserves the cancelled unconsumed request that incorrectly reappeared after hide/show. `background-intent-before.log` preserves the visible-only guard regression that blocked explicitly enabled hidden change delivery. Their source receipts are included.

The independent navigation failure originally held a newer image across an older navigation ACK and observed no paint within 5 seconds. Its original diagnostic fixture, TAP and source hashes are retained. The diagnostic uses its original scratch dependency paths. The final permanent test intentionally prevents that premature image: it holds two real navigation responses, verifies zero image admissions until both complete, then receives exactly one image of the final URL. `queued-navigation-before.tap` preserves the earlier implementation's failure of that permanent control.

The two Android-review launcher failure TAPs are retained because the initially selected executable paths were absent. The final independent run used the installed Chromium binary with the sandbox still enabled; no test assertion or source change was made for those setup failures.

## Reproduction

Run from `cloud/` with dependencies matching the committed lockfile. Select an installed Chromium via `WUT_CHROMIUM`, or set `WUT_RECEIVER_ENGINE=firefox` / `webkit` and the corresponding `PLAYWRIGHT_BROWSERS_PATH`.

```sh
node --test --test-reporter=tap test/receiver-capabilities.test.mjs
```

The Chromium author gate additionally includes `test/peer-session-recovery.test.mjs`, `test/stream-receiver.test.mjs`, `test/stream-budget.test.mjs`, and `test/smart-network.test.mjs`. The existing Cloud CI test glob includes the new fixture. No workflow, version or production pin changed in this refit commit.

## Scope

The suite executes shipped receiver code in real browser engines against owned loopback HTTP JPEG fixtures. Its standalone-origin route exercises native Web Locks. It does not qualify real Android WebView hardware, TLS deployment, WAN/public relays, physical Host media capture or a complete release. It uses synthetic session identity only, and creates no external service or cost.
