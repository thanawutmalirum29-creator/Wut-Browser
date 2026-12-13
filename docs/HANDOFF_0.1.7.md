# Wut 0.1.7 · Development handoff

Continue on `feature/unified-browser-0.1.7` from `a8b6068`, which already includes `d391da7` from PR #16. The published baseline is Android 0.1.6 (7) and Web 0.3.1. Targets are Android 0.1.7 (8), Cloud and Desktop 0.1.7 and Web 0.3.2. No public Gateway is running. Keep distribution endpoints empty until the operator has verified both HTTPS origins.

## Checkpoint 1

- Checked PR #16 on GitHub. Pipeline checks succeeded on d391da7. Product evidence and post-merge reuse remain unverified.
- Added a registration-bound WebSocket for snapshots with independent control acknowledgments. The gateway accepts metadata requests without image transfer and restricts input fields and sequence acknowledgments. Updated the reverse proxy routes and Cloudflare deployment notes.
- Local Node 24.22.3 on Linux passed 12 gateway tests and 2 controller recovery tests. Run `npm --prefix cloud/public ci --ignore-scripts && npm --prefix cloud/public test` for the gateway checks.
- Continue with Android host, desktop runtime + recovery, receiver, container, verified parallel CI, release gates and low-speed multi-profile integration. Verify owner stop, stale registrations, unavailable endpoints, TURN and real Wolvesville separately. Device runs, installers, production signing and actual post-merge reuse require independent evidence.

## Checkpoint 2

- Runtime performs a sandboxed browser preflight before discovery. Hosts can open a second authenticated WebSocket and keep control acknowledgments independent of pending captures. A session reserves its input sequence before applying edits. A hidden client can suspend the stream.
- Owner revocation wins during controller I/O. Local tests passed 11 controller/recovery checks and 7 supervisor checks covering crash, hang, backoff and interrupted shutdown. The Chromium host passed the initial three tests of egress policy, state tamper rejection, failover and recovery. Integration and relay checks continue.
- Downloaded the official 0.1.6 APK and inspected it using the project's verifier with apksigner and aapt (35.0.0). Package dev.wut.browser, versionCode 7, production certificate and pinned SHA-256 matched. This does not verify a signed upgrade to code 8.
- Wolvesville failed to open in the host (ERR_EMPTY_RESPONSE). A normal Chromium navigation via the environment's standard proxy reached the official protection page with HTTP 403. No login, bypass or gameplay was attempted. Keep this separate from all controlled test sites.

## Checkpoint 3 · 2026-12-13

- Reconciled `0307f60` with `main` at `d48543a` (PR #16 merged 12:25:14 UTC). Both parents already contain `d391da7`. The merge tree on main equals the PR head tree. All four development commits remain ancestors.
- Inspected actual main evidence job logs for [Android/Cloud](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49109248348), [Web](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49109248312) and [runtime](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49109248307). All selected `pipeline` for the CI-only change. Product jobs and publication were skipped. No live product reuse can be claimed yet.
- Web 0.3.2 built locally with the locked dependencies and Node 24.22.3. Ten verifier controls passed. Next verify the new host and native paths and collect product evidence on the 0.1.7 PR.

## Checkpoint 4 · impaired network

The cgroup fix allowed two live, sandboxed Chromium profiles. The previous socket-close fixture counted two lost requests without the receiver ever leaving Online. Scope both cuts to the selected tab and truncate real HTTP bodies after the response headers so the browser reports the interruption. Observe the receiver's own recovery events.

Local Network E2E passed at 64/24 kbit/s with 400 ms minimum RTT, 927 ms sampled RTT, 10 snapshots (8 unchanged), 3 broken responses and one applied edit. This includes separate history/service workers, hidden transfer suspension, resume with the original document, scoped close and owner stop. This is an owned test site.

## Checkpoint 5 · build, integration and CI

- On Linux, Android 0.1.7 code 8 debug and instrumentation APKs built. Six app and 44 core tests passed. The APK packaging guard found no fixture CA/config or private keys. Device and production signer gates remain separate.
- Supervisor integration with two real gateways passed. Linux Electron 45.7.0 app isolation, failover, encrypted keyring reopen and built-in host stop passed. Web mixed tabs passed. The loopback TLS TURN relay decoded 360p and 240p, paused and resumed (10 frames). Another 37 Gateway, recovery, Desktop, host, watcher, Vault and Java updater tests passed.
- Verified all six PR #16 and main receipt ZIP digests (see CI_REUSE.md). Jobs can read the merged PR record and supersede obsolete PR revisions. The unit evidence gate checks the entire source inventory. Tested with all 50 real XML results, 11 verifier controls and actionlint 1.7.12.

## Checkpoint 6 · Android lint and Linux packages

- Android lint caught the API 28 executor call inside the host setup. Switched to ContextCompat's main executor. The API 33+ service requirement and device checks remain. Rebuilt both APKs and ran the unit targets with lintDebug (0 errors, 67 warnings, 1 hint).
- electron-builder created the x64 AppImage and Debian package. After packaging finished, both extracted executables launched under Xvfb and passed the isolation smoke on Debian 13. These are development builds, without a production update signature or system-wide installation.

## Checkpoint 7 · Docker

- Fixed BuildKit creating non-traversable 0444 directories. Chromium needed its user namespace probe and the zygote's chroot inside the new namespace. Retained zero container capabilities, a read-only root, no-new-privileges, the syscall profile, non-root user and Chromium sandbox. Privileged mode is unnecessary.
- Rootless Docker 29.9.2 passed preflight and the isolated container smoke (automatic registration, health, persistent identity, restarts before/after disable and explicit enable) on image `sha256:340da59e7071f9d79505cd151fc972369eeb5604dbb809181048371e3f3003fa`. Compose config passed. This executor required a temporary BuildKit secret mount for the npm proxy CA. No trust root or key was added to the distributed files.

## Checkpoint 8 · real Android host coverage and release notes

- Added a canonical instrumentation case for the Android Keystore signature, outbound TLS WebSocket registration, two private WebView displays, input retry, a decoded 360p capture, private-address rejection and independent close. It injects an owned HTML document and a loopback gateway, leaving the production URL policy in place. Debug fixture build, instrumentation compile, lint and CA/key containment passed locally. A successful emulator run is still required. The foreground-service lifecycle on a physical device is a separate field check.
- Updated the release notes from 0.1.6 to the version expected by the protected workflow. Cloud runtime and controller passed 13 tests. Local tested Docker export SHA-256 `8901dc6aa2d81c040ae4494f2ed10512ae6ec3e77e79645d3c181fb5e0bf0e6a`. The actual Host again returned ERR_EMPTY_RESPONSE for the official Wolvesville URL. No challenge, login or gameplay automation.
- Next inspect the 0.1.7 PR runs, especially Windows, Android API 35 and 37, raw evidence and the complete Web matrix. Never publish from the PR. Signing and a production install-r require reviewed main, the release environment and the pinned v0.1.6 APK.

## Checkpoint 9 · PR #17 desktop follow-up

- Opened [#17](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/17) on the existing branch. On 102da25, GitHub Actions runs 49110875363 and 49110875370 passed all 14 Web jobs. The repository verifier checked all 14 real Web ZIPs and reports against the PR tree. In run 49110875428 the three CI source receipts, Cloud Host raw reports (17 tests, 11 loopback frames), Docker, five concurrency levels and Android build passed. This is PR test evidence, not a main reuse result.
- The Linux job clicked a native view during the post-switch layout. Wait for the correct visible view and hit-test the input before sending trusted clicks. Windows selected Edge 158 and failed sandbox preflight before registration. Prefer system Chrome in the app and CI, retain Edge when Chrome is absent and keep the underlying exception locally. Do not disable sandbox or extend the registration wait. Recheck both platforms on the new revision.
- Local Linux passed the updated Electron app smoke, four Host and Supervisor cases and actionlint. This revision supersedes unfinished device jobs. Recheck both emulator lanes on the latest tree before approval.

## Checkpoint 10 · Host preflight and first frame

- Run 49111498796 on febac66 confirmed Windows Chrome refused the preflight profile despite the temporary --user-data-dir. Launch the same dedicated persistent context used for real tabs, remove it on exit and retain Windows known-folder discovery. Keep a per-profile scratch directory, scoped proxy and Chromium sandbox. Recheck Windows in Actions.
- The Linux runtime test also requested a frame while restoring two tabs. Wait for both owned documents, check the recovered URL, JPEG and sequence, and retry an unavailable compositor surface once without replaying input. The original 502 was intermittent (three local attempts passed on two CPUs). The revised tests passed 5/5 including real failover, recovery and the bounded capture regression on two CPUs.
- Web again passed 14 jobs. All three new source receipts matched the test tree. The downloaded production 0.1.6 APK matched the pinned hash, version, package and certificate. The current release verifier rejected the development signer as required. No v0.1.7 tag existed at this check.

## Checkpoint 11 · Desktop recovery and Linux installation

- Actions 49111974729 on 2180d9d passed the Windows native tabs, Host, Supervisor, failover and vault step with system Chrome. Linux passed all 23 Node cases, then the shell smoke missed the recovering state. Subscribe to the affected pane before the crash, verify the new document, original storage and unaffected sibling. Wait for actual native focus before sending a single trusted click. No test skip or longer timeouts.
- Rebuilt x64 Linux on Debian 13. Used dpkg with a disposable database and filesystem to install 0.1.7, run the installed executable through isolation, navigation, crash recovery and reopen, then purge the package. The direct FUSE mount is unavailable here. APPIMAGE_EXTRACT_AND_RUN=1 passed the full AppImage smoke. The revised unpackaged smoke also passed. These local packages have no production update manifest.
- Keep pending installer and Android results for diagnosis. Run the complete PR gates on the final tree before approval. Only artifacts for that tree and matching environments are eligible for reuse.

## Checkpoint 12 · Portable launcher and binary verification

- In job 151073654132, NSIS setup installed and passed two-tab isolation. Playwright timed out after 90 s on the portable wrapper. Its Electron launcher expects inspector output on stderr, which the wrapper need not expose. The portable-only test now runs the actual executable with an isolated temporary profile, attaches to its local browser endpoint, checks both native views against the same storage assertions and requires clean exit. No production debugger flags or dependencies were added. The wrapper path and both regular Linux installer tests passed locally. Recheck the portable EXE on Windows.
- Directly validated source receipts, test inventory, 50 Android unit tests, fixture exclusion and Cloud Host reports against 2180d9d. The GitHub APK is dev.wut.browser 0.1.7 (8), development signer. GitHub lint had 68 warnings (one more OldTargetApi on the hosted toolchain), 1 hint and 0 errors. The TURN loopback decoded 10 frames.
- Downloaded artifact 16675232464 from run 49111974729. Its GitHub SHA-256 matched. The inner Docker export hash was b011b8dc7e0c1c8765d1d10d8b5877c90b62cf35c952a4e3b1fe9798a9c16059. Checked the actual smoke ID against the OCI index, linux/amd64 manifest, config and layers (17 verified blobs). A PR archive cannot be staged for publication. Await the in-flight Android cases before starting the combined validation revision.

## Checkpoint 13 · Android emulator findings and combined validation

- Actions 49111974729 API 35 finished 38 cases with 36 passed and 2 allowed skips. The provider lacks support for the scoped profile operations. The release verifier accepted that raw report. API 37 had one failure (55 passed, 8 opt-in or separate cases) waiting for the first owned document title in AndroidHostDeviceTest. The Keystore challenge and first private display succeeded. Upgrade phases did not run on that revision.
- Replaced the data-URL loader in the test with a no-store HTML response for its exact owned HTTPS origin, after the normal address checks. All pages now use loadUrl. Assert that the two displays each loaded exactly once. Report the last title and document count on timeout. No longer time budget or exception for private endpoints. Fixture-enabled compilation, unit target, packaging checks and lint passed locally (67 warnings and 1 hint).
- At 2180d9d the real CI and Desktop receipts all validated, and the same verifier rejected a one-bit change to each local copy before extraction. Both failed desktop jobs were ineligible for reuse. ac63fe2 and c3356d1 saved the test fixes without superseding the in-flight emulators.
- This push triggers the complete PR checks including both desktop corrections. See [PR #17](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/17) for final results on the exact head and any outstanding field checks. The confirmed AppImage extraction option is in the release notes. Do not treat previous jobs, the optional official smoke or signed production upgrade as passed on this revision.

## Checkpoint 14 · Linux renderer loss

- Linux job 151081969301 passed 23 Node cases and the keyboard check but observed no recovery transitions at all. Waiting longer for a status would not establish that the renderer had actually exited. Require a dedicated Electron Tab process for the exact owned test URL, exclude shared processes, and observe render-process-gone before checking the UI and storage. Only this Linux test terminates its own renderer directly. The production process policy is unchanged.
- The revised full app smoke passed on two CPUs and through the self-extracting AppImage. Both package headers and the Web ZIP contents were accepted by the release checker. The non-fixture Android build and 50-test inventory, 11 CI controls and actionlint passed. All four original feature commits and PR #16's main merge are still ancestors.
- Windows job 151081969113 on 4d7e057 passed the setup and portable launches, both isolated views and the Desktop evidence validator. Both Web workflows passed 14 jobs and the container and network checks passed. Recheck the combined latest PR run. Use the PR body to record its outcome without invalidating the exact tested tree.

## Checkpoint 15 · protected release 49120111466

- The owner merged PR #17 on main at 9b25fba. Main Android/Cloud CI 49119707577 reused the verified PR device evidence, and the desktop lanes also selected reuse. Both Web workflows passed with product suites skipped. The protected stable job accepted the evidence, built and verified the signed Android APK, signed Desktop hashes, removed key material and authenticated the installer bytes.
- The release stopped while reading the first storage marker in 0.1.6 on the API 35 emulator, before adb install -r of 0.1.7. No tag was published. The diagnostic branch retrieves only the existing screenshot, UI hierarchy and certificate reports from SHA-256 pinned artifact 16678897984. It never receives signing secrets and runs no product suites.

## Checkpoint 16 · Uncover the 0.1.6 fixture before Write

- Run 49121670649 extracted the original UI evidence. The exact generated marker was present. The Wut keyboard covered the address and the Write button's tap point. The page still showed “Not read yet.” Android Back had left this in-app overlay open.
- Use the app's native Hide control outside WebView, wait for both keyboard controls to disappear and verify the visible typed value on the exact owned page. Find scroll targets only inside that page. Preserve the required fresh unread state, actual install -r, and all four storage comparisons.
- The temporary read-only job uses release 49120111466's exact signed APK (SHA-256 4363a0c7623237e9421b09f3192bf9a46442e0e96e63afba8f83c365c4012fc6) and published baseline. It can complete only the missing production upgrade on API 35. No signing keys, publish permission, rebuild or product suite rerun. A candidate artifact requires a passed upgrade. The protected publication remains separate.

## Checkpoint 17 · Signed production install-r passed

- [Run 49122041410](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49122041410) at d639da2 used the original 9b25fba APK and published 0.1.6, both with the pinned production certificate. API 35 emulator installation returned Success for 7 → 8 without an uninstall or data clear. The selected fixture tab and local storage, cookie, IndexedDB and cache values matched after a baseline process restart and again after install -r. Both fresh documents were unread before the explicit read. No physical-device or gameplay result is implied.
- [APK and verification reports](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49122041410/artifacts/16679138428) expire 27 December 2026 UTC. Upgrade evidence 16679727508 has digest 018c2b230858ab62b216da63d55a55b07e871990f3ca83b57a48b47dc9fbbb32. This separate result does not rewrite the failed run.
- Complete the missing packaging step only. Combine the original pinned distribution and successful upgrade evidence, using the original main source to archive the Cloud files and compute the inventory. Stage as a short-lived Actions artifact. No release, tag, draft, approval or secret access.

- Assembly run 49122604863 stopped before packaging. The ZIP utility needed its parent evidence directory created first. Create that directory explicitly. Signed Android artifact 16679138428 was independently downloaded and matched the original APK SHA-256, certificate report and successful install-r evidence byte for byte. Only assembly remains.
