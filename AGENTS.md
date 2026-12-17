# Working on Wut Browser

Read [project status](PROJECT_STATUS.md), [roadmap](ROADMAP.md) and [release controls](docs/RELEASE_PIPELINE.md) before changes. Check in-flight releases, recovery jobs and overlapping pull requests before merging. Do not advance main during publication that requires its exact SHA. Keep release evidence tied to the tested files, build tools, runner and signing identity. Preserve existing data, app ID, browser profiles and Local and Cloud modes.

Ship Android, Windows, Linux, Web/PWA and Cloud Host together for every Stable release. Advance the primary Pages site with the verified archive from that release and confirm the live site before reporting completion. The dedicated scanner is a separate service.

Use the next Stable number from the last published release on all platforms. Patch and minor are single decimal digits. Carry after 9, as in 0.0.9 → 0.1.0, 0.4.9 → 0.5.0 and 0.9.9 → 1.0.0. Increment Android versionCode once per release. Keep the rule in scripts/android_versions.py and its tests in sync.

Release only Stable versions of the main app. Do not publish a trial, Lab or Preview. Keep the production signing identity and in-place upgrades. See [release controls](docs/RELEASE_PIPELINE.md) for the 0.4.1 short qualification.

Wut Keyboard is the common keyboard for every Wut product. Its original web layouts came from this repository. Change the [central WutOS spec](https://github.com/thanawutmalirum29-creator/WutOS/tree/main/keyboard) once and follow [the generation and verification procedure](docs/KEYBOARD_OVERLAY.md). Keep the Web, Compose, Cloud and desktop clients in sync with the Android IME. Avoid logging typed content or transferring edits outside the selected session. Keep the system keyboard available by explicit choice.

Use the browser repository as the sole source of browser code. WutOS consumes signed stable APKs. See [architecture](ARCHITECTURE.md) and [handoff](HANDOFF.md) for integration checks.
