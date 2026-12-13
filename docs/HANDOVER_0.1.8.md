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
