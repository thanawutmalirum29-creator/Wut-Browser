# Desktop capture lifetime and prebuilt distribution repair

This bundle preserves development evidence for the concrete capture defect found while qualifying `8620e2b`. It is **not a replacement for fresh Windows or full candidate CI**. The local author commits are `e333dee9e31bae53b759cc7b9fc6eecc1b8dbf86` (capture ownership) and `8eb9c44a6f2a1e9128b065f8cf91c4103f66f7f6` (prebuilt module closure). Root integrated them without a conflict as `a13a121` and `02477ed`, then compared all six source hashes with the independent approvals.

## Defect and behavior

The identical finite-navigation regression fails on the unchanged candidate after 18,544 ms: a pending Chromium screenshot survives Navigate, Back, Forward and Reload, then the normal operation timeout restarts an otherwise responsive renderer. The corrected case completes in 772 ms, returns `recovering` for the stale frame, retains the same two pages and profiles, and obtains a fresh 231 × 180 image with the actual 901 × 701 viewport intact. The original Windows failure separately remains in run `49366700829`; it did not include a CDP trace, so local reproduction alone does not prove Windows is fixed.

The Host now owns a disposable capture CDP session separately from primary input, touch and screencast. A new main-frame document invalidates only that capture. Late attachments, measurements, images and cleanup cannot affect a newer lease. One retiring session blocks replacement until it is actually released; closing the Host rejects both current and already-waiting work promptly. Same-document hash and history-state changes retain the current capture. The existing health and operation bounds remain 8 and 18 seconds, and real hung-renderer recovery remains enabled.

## Actual verification

| Proof | Result and limit |
| --- | --- |
| Identical finite-history harness | Original source fails; corrected real sandboxed Chromium passes with fresh-image, retained-profile and viewport assertions |
| Capture helper | Eight ownership, delayed-attachment, late-result, detach and close cases pass |
| Existing combined Host gate | **15 passed / 1 failed / 0 skipped**; genuine 8-second hung recovery, Auto Fit, profiles, input, navigation and failover pass |
| Remaining local failure | Unchanged egress test cannot enumerate native network interfaces in this execution environment. Direct `node:os` reproduces `uv_interface_addresses` error/EPERM. This is retained as a failure, not reported as a green gate |
| Independent capture review | Twelve focused cases pass, including eight real navigation/capture overlaps, same-page/profile retention, ten keyboard batches, touch ACKs, continuing primary CDP screencast, same-document retention, one private-session limit and close during cleanup |
| Root integrated checks | Existing Python CI decision suite 69/69 and capture helper 8/8 pass; exact approved source hashes match |

The independent browser fixture uses sandboxed Chromium 151.0.7922.34 on owned local pages. Raw CDP screencast continuity does not constitute a new remote WebRTC, Windows, physical-device or WAN measurement. Original setup and fixture-cleanup failures are preserved alongside the corrected fixture runs.

## Prebuilt Host import closure

The pinned v0.2.0 image did not contain the new helper. Its updated `browser.mjs` overlay therefore failed actual Node module loading with `ERR_MODULE_NOT_FOUND`, even though ordinary source-built Docker and Electron packages already include the file. One read-only overlay mount now supplies `capture-lifetime.mjs`.

The same offline linker reconstructs the relevant ten-module pinned Host/vendor layout plus actual overlay entries. Before the mount it fails and the static installer regression reports 2/3 passed; after the mount, actual `browser.mjs` and `index.mjs` imports succeed and all 3/3 installer tests pass. An independent reviewer repeated both import linking and the static tests, verified all 15 unique read-only overlays, and confirmed unchanged image/Caddy pins, dependency records and ten security/network/build/installer files. Docker, the supervisor and Chromium were not started by this linker, so container and deployed TLS checks remain their separate CI gates.

`files.json` records exact sizes and SHA256 values of copied original receipts, logs and harnesses. Paths and original local commit identities inside those receipts are preserved rather than rewritten as new test executions. Literal-test-declaration follow-up `0bea0ec` (integrated as `97450c9`) changes only two generated names to explicit test registrations using the same assertion body. All eight cases pass; the unchanged artifact validator now inventories all eight names, independently reviewed. `literal-inventory-followup.json` and its separate TAP retain the changed test hash without rewriting the earlier source-bound evidence. Browser/helper bytes are unchanged.
