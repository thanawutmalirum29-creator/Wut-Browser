# 0.4.6 focused checks

For the new web receiver use [Scan QR](https://wut-scan-qr.thanawutmalirum29.workers.dev/). The primary Pages site now uses the verified Web 0.4.6 release. The dedicated scanner is the origin authorized by the separate relay for browser pairing. The scanner and its Worker have a separate origin and separate browser storage. Existing installations and profiles keep their own local data. Pair once on the new site. WUT1 and WUT2 pairing still require user action.

## Findings

The old browser checked the optional relay field before checking the invitation. A blank field produced a QR failure, even with a readable code. A browser cannot use the Android TCP listener. The installed configuration in 0.4.5 contained no approved relay. Those observations explain the displayed error. They do not establish a cause for every network failure after 0.4.1.

The new receiver validates the invitation and time, loads the distribution's approved relay and checks its digest before sending a packet. The Worker requires a proof of route ownership and a session filter from that owner. The actual authorization stays on the host. The old self-hosted relay retains its independent host and origin lists.

## Local evidence

- 20 Android JVM and Robolectric cases in CloudRouteTest (4 selected), CloudShellLocalTest (2 selected), MenuKeyboardLocalTest (5), WebsiteKeyboardTest (5) and ApkDeltaTest (4). They cover route choice, invitation replacement, opaque filters, the settings sheet at its lower boundary, keyboard choice, language, log export and update selection.
- 9 Node cases in cloud/scan/local.test.mjs, cloud/test/keyboard-preferences.test.mjs and cloud/test/peer-error.test.mjs. A local Workers runtime and an intercepted Chromium page used an actual QR image in a synthetic camera stream. The worker rejected wrong identity, origin, route and stale invitation cases. Successful pairing selected a named host and survived reload. A local fixture returned a decoded 320 × 180 JPEG and acknowledged a Tab command.
- 3 selected relay compatibility cases in desktop/host/test/peer.test.mjs and 4 focused Python checks of release channel selection, public key consistency and host rollback.
- The Web scanner was built with the pinned relay and the packaging configuration was checked with Wrangler in dry-run mode. No test calls were made to the production host.

No physical Android or iPad, two-carrier, real hotspot, signed upgrade, sustained stream or game test was performed for this change. No GitHub test suites were requested. Local UI tests verify geometry and state, not physical frame pacing.
