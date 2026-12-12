# Wut Browser v0.1.0 — Experimental preview

The first Android preview of Wut Browser, a local gaming browser built with Kotlin, Jetpack Compose, Android System WebView and AndroidX WebKit. Games execute on the device and connect directly to their services. There is no Wut backend, remote browser or cloud gaming layer.

**Requires Android 8.0 / API 26 or newer.** Application ID: `dev.wut.browser`.

## รุ่นทดลองแรก

รุ่นนี้มีระบบหลายแท็บ โปรไฟล์แยกเมื่อ WebView รองรับ แบ่งหน้าจอ โหมดเกม ตัวจัดการทรัพยากร และหน้าดูประสิทธิภาพ เริ่มต้นที่ทางเข้าเล่น Wolvesville จากเว็บไซต์ทางการ และเพิ่มเว็บไซต์เกม HTTPS อื่นได้

โปรดอ่าน [รายงานผลทดสอบ](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/docs/TEST_RESULTS.md) ก่อนใช้งานจริง การล็อกอิน Wolvesville ที่ตรวจใน Chrome บนคลาวด์ไม่ใช่การยืนยันว่าเกมทำงานครบใน Wut บน Android ค่าที่ไม่มีการวัดจะไม่ถูกแสดงเป็นผลทดสอบผ่าน

## Included

- Persistent tab metadata, retained WebViews across tab switches/resizes, duplicate/pin/reorder controls, and confirmation before closing protected tabs.
- Real AndroidX WebKit profiles with names/colors and feature gating; same-profile sharing and supported per-profile clearing.
- Two-pane split view, plus four panes on qualifying large screens; adjustable dividers, pane selection and single-pane expansion.
- Gaming mode with a draggable return control, optional screen-awake behavior, orientation preference, tab-switch gesture and external-keyboard shortcuts.
- Conservative resource modes and Active / Background / Suspended / Unloaded / Disconnected states, with explicit renderer recovery.
- Actual main-process RAM/CPU diagnostics, WebView/tab counts, UI callback cadence and renderer-event information.
- Thai/English UI, dark/light/system appearance, HTTPS browsing, upload picker and permission prompts.
- User-initiated GitHub release checks and APK verification by checksum, package, newer version code and matching installed signer.
- A bundled local test lab, JVM/device tests, GitHub Actions workflows and architecture/security/build documentation.

The starter URL is `https://www.wolvesville.com/?play`, reached from the official website's browser-play control. Wut Browser is independent of Wolvesville and does not modify game code or implement bots, macros or anti-cheat bypasses.

## Verified during local preparation

The app APK and instrumentation APK assembled successfully. **11 JVM tests passed**. Debug lint completed with no errors and retained 36 warnings plus one hint. The examined local debug APK passed Android `apksigner` verification.

The local software emulator did not finish booting within 480 seconds, so **no local Android instrumentation case ran and no app RAM/CPU/FPS benchmark was obtained**. KVM-backed CI results, if completed for this release, must be read in the test report with their exact run and commit. An authorized email login reached the Wolvesville lobby in cloud Chrome; Android WebView game login and gameplay require their own evidence.

## Installation and updates

Download the APK asset attached to this release and use its accompanying checksum/signature evidence. Android will ask before installation and may require permission for the source app. Test on a device where an experimental browser is appropriate.

Read the asset's signing label: a debug preview and a dedicated release-signed APK are different distribution identities. In-place updates require the same package and compatible signing key; do not uninstall an existing installation whose browser data you need to keep. An update can stop live gameplay, so install between game sessions.

## Known caveats

- Profile isolation and per-tab muting depend on the installed WebView. Unsupported profiles are blocked instead of being silently merged into the default session.
- Actual audio-playing state is unavailable through the chosen APIs; the UI does not invent it.
- `Suspended` uses per-view `onPause()` and does not guarantee that all JavaScript, audio or sockets stop. Android can kill the process even with Keep running enabled.
- Process recovery restores saved metadata/history and persistent profile storage where available, not a live JavaScript heap or existing game connection.
- Google/OAuth may require an external browser. Its cookies are not automatically transferred into Wut Browser.
- RAM/CPU figures describe the main app process and exclude separate renderers. UI callback cadence is not game FPS.
- Loaded profile deletion may complete only after the app process restarts. Full clearing requires the supported WebView API.
- App-owned metadata/history is encrypted; WebView's own databases remain managed by Android/WebView. There is no cloud sync or profile export.
- Physical-device sustained performance, full accessibility/input acceptance, long-duration leak analysis and real-game network recovery require further evidence.
- There are no iOS/iPadOS or Windows builds in this release.

[README and build instructions](https://github.com/thanawutmalirum29-creator/Wut-Browser#readme) · [Test results](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/docs/TEST_RESULTS.md) · [Complete limitations](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/docs/LIMITATIONS.md) · [Security](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/main/docs/SECURITY.md)
