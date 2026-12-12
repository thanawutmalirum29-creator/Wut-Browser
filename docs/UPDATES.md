# Update and signing contract

Wut Browser checks the public GitHub repository `thanawutmalirum29-creator/Wut-Browser` directly. It has no application backend and sends no game session data to the update endpoint. Checks, downloads and installation are user initiated. Gameplay is never interrupted by an automatic update.

## App flow

1. Read `GET /repos/thanawutmalirum29-creator/Wut-Browser/releases/latest` over HTTPS. Preview builds also inspect the first 20 published releases because GitHub's latest endpoint omits prereleases.
2. Compare semantic versions numerically. Ignore drafts and release tags that do not match the app's semantic version format.
3. Choose an APK attached to this exact repository. A release APK takes precedence over an APK whose name includes `debug`.
4. Download into private app cache on an IO dispatcher, with a 150 MiB limit, timeouts, explicit HTTPS redirect host validation and no browser cookies. Only GitHub's known release delivery hosts are accepted.
5. Require the asset's `sha256:` digest from GitHub. A missing digest is reported as unsupported for automatic installation. Verify the entire file and exact advertised length.
6. Parse the APK with Android PackageManager. Require package name `dev.wut.browser`, a versionCode greater than the installed app, and exactly the same current signing certificate set as the installed app.
7. Immediately before installation, recheck cached file digest and package/signature metadata. Share only that file through FileProvider, with a temporary URI read grant.
8. Android's package installer verifies the APK itself and obtains the user's installation approval. The app does not grant itself permission to install unknown applications.

The updater preserves profile and session data by updating the same package in place. It never uninstalls, clears app data, rotates the encryption key or deletes profile directories as part of updating. Android may stop the app process during installation, so live WebSocket connections and JavaScript state cannot survive an app replacement. Persisted profile storage and browser metadata should survive; verify this with the upgrade test described below.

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

## v0.1.2 release gate

The current workflow requires `tag=v0.1.2`, `prerelease=true`, and `evidence_run_id` from a successful **full** `Android build and device tests` run for the exact dispatch source commit. It reads the named artifact and checks the actual JUnit cases, all 12 critical network scenarios, same-source upgrade, and unmodified published-source v0.1.1 migration. A green targeted migration-only run or a run from a different SHA is insufficient. Run full CI again after a merge changes the release SHA.

Before publication, the workflow downloads the existing v0.1.1 production APK, verifies its pinned bytes, checks both actual APK packages/versions/certificates, and tests `adb install -r` on a fresh disposable Android emulator. The signed upgrade test uses the bundled fixture UI to seed and read cookies, localStorage, IndexedDB and CacheStorage across a baseline process restart and the actual production update. It refuses an emulator that already contains Wut rather than removing an existing installation. No debug bridge, test certificate trust or copied game credentials are involved.

The workflow appends observed source/run/test counts/checksums to its Release Notes after all gates pass. Public evidence files and controlled-fixture screenshots accompany the APK. Failure artifacts are retained even if publication is blocked. The private signing file is removed before the emulator step and is never part of an uploaded directory.

For a later version, update the reviewed baseline tag/source/APK digest, expected version transition, migration assertions, and corresponding release gates together. Preserve the existing production signer; never relax an equality or replace a failing migration assertion merely to publish. The v0.1.2 guard intentionally refuses an unreviewed later tag or stable-channel claim.

## v0.1.0 limitations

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
