# Update and signing contract

Wut Browser checks the public GitHub repository `thanawutmalirum29-creator/Wut-Browser` directly. It has no application backend and sends no game session data to the update endpoint. Checks, downloads and installation are user initiated. Gameplay is never interrupted by an automatic update.

## Stable v0.1.6

Android 0.1.6 (code 7) checks GitHub's latest stable release by default. Use the signed APK and SHA256SUMS from the [versioned release](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.6). Keep v0.1.5 installed when updating.

The designated v0.1.6 main push uses five short Cloud Play checks with 1, 2, 4, 6 and 8 streams. The report records the omitted endurance runs as `not_run`. The exact source, full Android CI, production signer and in-place upgrade from v0.1.5 must all verify before publication. See [Cloud Play CI](CI_CLOUD_PLAY.md).

## Published v0.1.3 verification — 13 December 2026

[v0.1.3 Preview](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.3) was published at **02:35:22 Asia/Bangkok on 13 December 2026**. The tag points to `f878fd6e770963c336ff9739f97ca1493b086d7b`, the exact source that passed [full CI 49013782478](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49013782478) and [signed release 49016293729](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49016293729). This is an executed publication result; the contract below explains its gates.

| Published item | Independently verified value |
| --- | --- |
| APK | [wut-browser-0.1.3.apk](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/wut-browser-0.1.3.apk), 12,350,508 bytes |
| Package/version | `dev.wut.browser`, `0.1.3`, versionCode `4`, non-debuggable, minimum API26 / target API36 |
| APK SHA-256 | `d8a4a294e116e2c5b54865db0e2dbe98ce8d9149ed746d51ad7cb4cf3372caae` |
| Matching production certificate SHA-256 | `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71` |
| Published baseline | v0.1.2/code 3, SHA-256 `622d40651975e0f5c47f76d9e0f65f0fbf8d234166b10541db29984aaa7e1d91` |
| Production in-place update | API35 emulator, actual signed code 3 → 4 `install -r`, baseline fresh-process preflight and post-update four-store readback passed; no uninstall or app-data clear |
| Public delivery | APK, [SHA256SUMS](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/SHA256SUMS) and [Release Notes](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.1.3/RELEASE_NOTES.md) downloaded successfully; public APK signature checked independently |

All 11 published assets' sizes and API digests matched the inspected distribution. The release body matched its attached notes. The signed build reran all 45 JVM tests and all 87 Gradle tasks, with 0 lint errors, 46 warnings and 1 hint. Production packaging checks confirmed absence of the test fixture CA/config and private fixture keys. The release archives preserve the original controlled-device results and actual signed-update captures beyond temporary Actions artifact retention. Compact receipts and their digests are indexed in [the release evidence manifest](evidence/v0.1.3-release/manifest.json).

The selected owned fixture and all four Cookies/localStorage/IndexedDB/CacheStorage markers survived the production update under the recorded 35-second live / 5-second background settling condition. This result does not promise a live game, arbitrary last-millisecond writes, SessionStorage or JavaScript state survives installation. Physical-device upgrade, real Google sign-in and Wolvesville gameplay remain Not Tested in this qualification, so the release remains Preview.

## App flow

1. Read `GET /repos/thanawutmalirum29-creator/Wut-Browser/releases/latest` over HTTPS. Preview builds also inspect the first 20 published releases because GitHub's latest endpoint omits prereleases.
2. Compare semantic versions numerically. Ignore drafts and release tags that do not match the app's semantic version format.
3. Choose an APK attached to this exact repository. A release APK takes precedence over an APK whose name includes `debug`.
4. Download into private app cache on an IO dispatcher, with a 150 MiB limit, timeouts, explicit HTTPS redirect host validation and no browser cookies. Only GitHub's known release delivery hosts are accepted.
5. Require the asset's `sha256:` digest from GitHub. A missing digest is reported as unsupported for automatic installation. Verify the entire file and exact advertised length.
6. Parse the APK with Android PackageManager. Require package name `dev.wut.browser`, a versionCode greater than the installed app, and exactly the same current signing certificate set as the installed app.
7. Immediately before installation, recheck cached file digest and package/signature metadata. Share only that file through FileProvider, with a temporary URI read grant.
8. Android's package installer verifies the APK itself and obtains the user's installation approval. The app does not grant itself permission to install unknown applications.

The updater uses an in-place update of the same package to retain existing app and profile data. It never uninstalls, clears app data, rotates the encryption key or deletes profile directories as part of updating. Android may stop the app process during installation, so live WebSocket connections and JavaScript state cannot survive an app replacement. Persisted profile storage and browser metadata require the separate upgrade proofs described below; their results apply to the tested provider and recorded conditions.

## Signing key setup

Keep one dedicated Wut Browser signing key for all versions. Do not reuse another game's signing key. Back up the key and its password securely; losing it prevents normal in-place updates. Do not place a keystore, password, `.env`, signing JSON or a base64 copy of a key in this repository.

Configure the following GitHub Actions secrets in the repository's `release` environment or repository secrets:

| Secret | Contents |
| --- | --- |
| `WUT_SIGNING_KEYSTORE_BASE64` | Base64 representation of the dedicated keystore file |
| `WUT_KEYSTORE_PASSWORD` | Keystore password |
| `WUT_KEY_ALIAS` | Signing key alias |
| `WUT_KEY_PASSWORD` | Private-key password |

Gradle reads the local keystore path from the environment variable `WUT_KEYSTORE_PATH`. The release workflow reconstructs the secret keystore into the runner's temporary directory with restrictive permissions, signs there, and removes it in an unconditional cleanup step. No signing secret is an Actions artifact.

Run **Signed Android release** with the requested version tag. If the tag already exists, its exact commit is checked out. A new tag is created only when the tested and signed release is published, pointing at the immutable workflow-dispatch commit; it does not follow later changes to `main`. The workflow tests, lints, builds, verifies the APK with `apksigner`, checks that the APK's application ID and version name match the requested release, and publishes the APK plus checksums and public signing certificate details. It refuses to publish when signing secrets are absent. The workflow does not substitute an unsigned APK or an ephemeral debug key and label it a signed production release.

The ordinary CI workflow uploads a clearly labelled debug APK as a short-lived artifact. Android debug keystores are not a long-term distribution identity; debug APKs built on different machines may be signed differently. Users who install a debug preview cannot upgrade in place to a release signed with a different key. Keep test-only installations distinct from any supported release distribution and explicitly document the APK's signing identity in release notes.

## Reviewed publication contract

This section describes the reviewed v0.1.3 release configuration. The executed result is recorded above and in [TEST_RESULTS.md](TEST_RESULTS.md); the requirements remain useful for auditing the tagged source. A later documentation checkpoint does not change the published tag or APK.

| Item | Reviewed value |
| --- | --- |
| Requested tag/channel | `v0.1.3`, with `prerelease=true`; the workflow rejects a stable-channel claim |
| Candidate package/version | `dev.wut.browser`, `0.1.3`, versionCode `4`, non-debuggable universal APK |
| Published production baseline | [v0.1.2](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.1.2), versionCode `3`, asset `wut-browser-0.1.2.apk` |
| Published-source baseline | `a3e712cb0b453e82c5f61dc9fef2f998c54c7012` |
| Baseline APK SHA-256 | `622d40651975e0f5c47f76d9e0f65f0fbf8d234166b10541db29984aaa7e1d91` |
| Required production certificate SHA-256 | `ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71` |

### Exact-source CI and both device lanes

Merge the reviewed source, then run the full **Android build and device tests** workflow for that exact `main` commit. Supply its run ID as `evidence_run_id` to **Signed Android release**. The verifier requires a completed successful run from this repository's `ci.yml`, a `push` or `workflow_dispatch` event, the exact release source SHA, and successful `build`, `device-tests`, and `device-tests-api35-regression` jobs. A PR's synthetic merge run, a different commit, a targeted migration-only run, or a lone successful device job cannot satisfy this gate. Any change to the release source SHA requires matching full CI evidence, including a documentation-only change.

The verifier reads the actual JSON and JUnit results and inventories test methods from the checked-out source. It requires both unexpired artifacts and checks their source identity. A green status alone does not replace the evidence checks:

- **Canonical API37.0/google_apis/x86_64:** full source inventory, all 12 critical network scenarios, rendered English/Thai menu/network/profile controls, and actual `MULTI_PROFILE` plus `DELETE_BROWSING_DATA` capability. Critical independent-profile and native-operation cases must pass without skips. The six shared/independent 2/4/8-tab populations require actual resident views, five persistent store readbacks, fresh Service Worker challenge responses, tab-local SessionStorage, preserved live documents, and measured main-process memory. Synthetic login/logout, user-gesture popup sharing, retained-profile lifecycle and resource protection have separate assertions. Scoped clear must complete twice with a durable checkpoint before success, while unrelated data remains intact.
- **Focused API35/google_apis/x86_64:** the selected regression inventory must agree with the source and JUnit output, including every focused independent-session case in the current source, profile route changes, storage and English/Thai UI. Its smaller scope excludes the 2/4/8 matrix. Unsupported native profile operations may be explicitly skipped only with matching capability evidence; an allowed renderer-termination skip is also reported. These skips do not count as native-clear success.

Both lanes additionally require the three actual GamingControls UI cases and their eleven hierarchy/screenshot pairs: fullscreen choice/cancellation/remembering and restoration, resource-warning cancellation/acceptance, and popup return/external-login explanation, including the owned page before its popup gesture. The repaired observer requires actual document layout/hit testing, correct root-to-screen geometry and one native tap with a trusted event/activation witness; it does not invoke a JavaScript click or replay the input. The independent popup contract requires native opener/postMessage, window.close, Android Back, durable child mapping, a popup above 32 saved metadata rows, and an owned HTTPS redirect to the browser-only Google destination. The owner cancelled the disable-zoom feature on 13 December 2026; natural WebView zoom behavior is restored, and the associated no-zoom assertions are no longer release gates. Historical failed runs remain recorded in PROJECT_STATUS.md and TEST_RESULTS.md. Adaptive evidence independently verifies both fullscreen modes, preserved live documents, per-request admission and persisted choice. A real Google account, a completed external-browser sign-in, and transfer of browser cookies are not covered or claimed.

The encrypted SessionStore case restores 65 tab/profile mappings in each fullscreen preference and verifies missing/future preference migration. This is metadata persistence, not 65 simultaneously running games. The eight-profile upgrade also preserves the remembered fullscreen value across its fresh-process and code-5 phases.

The canonical sequence is full suite at code 4, independent-profile upgrade 4→5, published-source migration 3→4, then ordinary same-source upgrade 4→5. The preserved code-4 app, test APK and metadata must be restored byte-for-byte for the later phases; no downgrade is used.

| Persistence proof | Required observations |
| --- | --- |
| Eight independent profiles, same source, code 4→5 | Seed, fresh-process preflight and `adb install -r` verification in three observed processes; eight exact native profile IDs and distinct five-store markers; one retained closed profile reopened; original app metadata preserved; the exact pending deletion completed; an unregistered native profile left intact. Source manifests and the seed checkpoint must match, and readback must not reseed storage. |
| Published v0.1.2 source, code 3→4 | Unmodified baseline production and test sources at the pinned commit; baseline seed/preflight and candidate verification; matching Cookies, localStorage, IndexedDB and CacheStorage markers; eight restored tabs and encrypted metadata; candidate network mode `SYSTEM`. |
| Ordinary same-source, code 4→5 | Separate seed/preflight/update tests and matching four-store markers before and after the version increment. |

These debug-instrumentation proofs establish the recorded settled fixture behavior and metadata preservation. They do not establish production signing continuity, survival of a JavaScript heap or live connection, or a real game's authenticated session.

### Separate production-signed UI update

Before publication, the workflow downloads the published v0.1.2 APK and verifies the pinned bytes. It checks both APKs' actual package IDs, versions, non-debuggable status and exact production certificate. It builds/tests/lints the signed candidate and verifies that test-only network trust and private fixture keys are absent from the production app.

A fresh disposable API35 emulator then installs the published production APK, seeds the bundled Default-profile fixture through the UI, performs a separate baseline process-restart preflight, and runs `adb install -r` with the signed v0.1.3/code 4 candidate. It must restore the selected fixture tab and all four Cookies/localStorage/IndexedDB/CacheStorage markers. The harness refuses an existing Wut installation and verifies no default network before the first launch. It installs no instrumentation APK, reads no app-private data, enables no WebView debugging, and adds no TLS trust exception. A shell-owned accessibility helper requires fresh captures and fresh readback after restart/update; screenshots provide visual context, while the complete four-value check comes from the current accessible UI response and saved hierarchy.

The signed fixture is allowed 35 seconds of live settle time and 5 seconds in the background before the preflight stop; the conditions are recorded in the result. This is not immediate-crash durability, Service Worker isolation, physical-device testing, or gameplay continuity. Those scopes must not be inferred from the four-store production gate.

After every gate passes, the workflow appends the observed source/run/test counts, checksums, matching certificate and signed-update result to Release Notes. It attaches machine-readable evidence, controlled-fixture captures and build reports to the release. Failure artifacts are retained when publication is blocked. The private signing file is removed before the emulator step and is never part of an uploaded directory.

For another version, review the tag/channel guard, baseline source and APK digest, expected version transitions, fixture assertions and evidence validators together. Preserve the production signer and all data-preservation assertions. The reviewed v0.1.3 gate intentionally rejects an unreviewed later tag or a stable-channel claim. The source of truth is [release.yml](../.github/workflows/release.yml), [verify-release-evidence.py](../scripts/verify-release-evidence.py), [profile_evidence.py](../scripts/profile_evidence.py), [verify-release-version.py](../scripts/verify-release-version.py) and [signed-upgrade-smoke.py](../scripts/signed-upgrade-smoke.py).

## Update limitations

- Signing-key rotation is intentionally rejected by the in-app verifier. Supporting rotation needs a separately tested signing-lineage policy; accepting any unrelated certificate is unsafe.
- A SHA-256 digest is an integrity check against repository metadata. It does not replace APK signing or Android's final package verification.
- First installation relies on the user's trust in the repository/distribution and Android's installer. The app can compare future packages to its own installed signer only after installation.
- This version does not support delta updates, split APK delivery, Play App Signing, background installation or silent installation.
- GitHub rate limits and unavailable network connections are surfaced as errors. The app does not embed a GitHub token.
- Runtime browser profiles belong to Android System WebView. App signing, WebView updates and operating-system behavior all affect compatibility; do not claim live match state survives an update.

## Sources

- [GitHub releases REST API](https://docs.github.com/en/rest/releases/releases)
- [GitHub release asset metadata and digest](https://docs.github.com/en/rest/releases/assets)
- [Android PackageManager](https://developer.android.com/reference/android/content/pm/PackageManager)
- [Android SigningInfo](https://developer.android.com/reference/android/content/pm/SigningInfo)
- [Android FileProvider](https://developer.android.com/reference/androidx/core/content/FileProvider)
