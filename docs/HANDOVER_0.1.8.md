# Wut Browser 0.1.8 handover

Branch `feature/wut-0.1.8-direct-parallel` · [PR #19](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/19) · Android 0.1.8 (9), Desktop/Cloud 0.1.8, Web 0.3.3.
Use `git log -1 --format=%H` for the current checkpoint. Do not copy connection codes, grants, keys or signed artifact URLs into this log.

## 2026-12-13 · Recovery from 2341f5043877621daac6bf7f4c19c85b2f086878

- Base main `ab066df0627f09b87c8377d8dd677288b31c1301`. Published v0.1.7 is the signed upgrade baseline.
- [Run 49130899098](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49130899098) failed in both Desktop fixtures and the Android API 35, API 37 canonical and controls jobs. Windows reported a missing local-quality.cjs. Linux timed out before firstWindow. Both copied the same incomplete dependency tree before tabs.cjs loaded. The fixture now takes its root modules from electron-builder.yml and checks them against source, including both preloads.
- Android artifact 16683374233 showed a rendered 1 while failure.xml still exposed the plain W with an empty description. Recreate only the control on mode changes, expose the button role, refresh stale accessibility observations and wait for updated bounds after the single real swipe. Require the post-drag XML and PNG, first/second/first taps, identical documents and profiles, and a return to plain mode.
- Local Web build, JS syntax and 11 Python CI tests passed. Await fresh CI for this checkpoint. Keep all eight lanes and canonical checks enabled.
- Next work covers endpoint discovery, verified IP TLS, provider proxy support, live Direct media/input and revocation. Internet/4G/5G reachability remains unverified. No paid infrastructure or provider account is attached.
- Before release, check exact PR and main heads, full run/evidence comparison and both Web workflows. Only after qualification use the protected stable release path and verify the signed install over 0.1.7, assets, update feeds and production website.

## 2026-12-13 · Direct Cloud and Web qualification

- Previous fix `e64e5f1a06fb429a730e2c0d81cb50370073669d`, CI 49134156857. Both Desktop installers and network tests passed, as did API 37 controls, Cloud Host and the stream jobs. Web 49134156867 and Web runtime 49134156840 passed. The remaining Android lanes and evidence checks were running at this checkpoint. Never transfer these results to a changed tree without validation.
- Owner command `bash cloud/install-direct.sh` supports automatic AWS IMDSv2, GCE, Azure, interface IPv4, matched public DNS, RunPod proxy and a preconfigured managed proxy. The IP Caddy policy uses the LE shortlived profile with default SNI. Probe credentials are distinct from invitations, and per-device revocation uses a non-secret fingerprint. See cloud-host-container.md for prerequisites and limits.
- On the first local Pages check, Wrangler combined the wildcard CSP with the worker CSP and blocked remote hosts. The worker route now detaches the wildcard policy before replacing it. The main page remains self-only for connections. Verified both response headers with Wrangler and reran the Direct flow through its local server.
- Local results while developing this checkpoint include 15 Python checks, 20 public/owner Node tests, 21 Desktop tests and 4 sandboxed host tests. Docker smoke passed with an ephemeral npm proxy CA after the stock local build failed TLS validation. Caddy 2.11.9 validated DNS, IP and proxy modes. The first Firefox launch timed out and WebKit was missing on the base machine. The matching Playwright 1.62.1 image passed tabs, both keyboard engines, 139 adaptive and 223 runtime assertions. These are development checks, separate from signed evidence.
- Direct HTTPS/WSS on loopback passed real Chromium pairing, reloading a saved grant, Auto selection, changed and unchanged JPEGs, game clicks, Thai input, network recovery, independent profiles and revocation. CI now requires this flow. No Internet, mobile carrier, commercial VM or public certificate issuance claim.
- Next run the complete PR checks on the new head. Verify the APK hashes, eight-lane comparison, Android API 35 and 37, and required Web checks before ready/merge. Preserve the protected release workflow, check its signed upgrade evidence and verify the public downloads and Pages version.
