# Wut Browser v0.1.0 — Experimental preview

The first Android preview of Wut Browser: a local gaming browser built with Kotlin, Jetpack Compose, Android System WebView and AndroidX WebKit. Websites run on the player's device and connect directly to their services. Wut has no backend, remote browser or cloud-gaming layer.

**Android 8.0 / API 26 or newer · Application ID `dev.wut.browser` · Version code `1`.**

## รุ่นทดลองแรก: สถานะที่ตรวจแล้ว

รุ่นนี้ Build และทดสอบบน Android emulator จริงแล้ว ชุดทดสอบปกติใน CI มี **14 รายการ: ผ่าน 10, ข้าม 4, ไม่ผ่าน 0** ขั้นตอนเตรียมข้อมูล ตรวจในโปรเซสใหม่ก่อนอัปเดต และตรวจหลังติดตั้งทับผ่านแยกกันทั้ง 3 ขั้นตอน พร้อม Unit test 11 รายการที่ผ่าน

ทดสอบ 1/2/4/8 แท็บโดยสลับ 100 ครั้งต่อจำนวนแท็บ ตรวจการแยกข้อมูลโปรไฟล์ การคง WebView ระหว่างสลับ/หมุนจอ การกู้คืนหลังหยุด Renderer และการเก็บข้อมูลที่เข้ารหัส ผลนี้ใช้เว็บทดสอบในเครื่อง ไม่ส่งโหลดหนักไปยังเซิร์ฟเวอร์เกม

**ยังไม่ได้ยืนยันการล็อกอินหรือเล่น Wolvesville ใน Wut บน Android** การล็อกอินอีเมลจนถึงล็อบบี้ที่สังเกตได้เป็น Chrome บนคลาวด์ อ่าน [ผลทดสอบและขอบเขต](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.0/docs/TEST_RESULTS.md) ก่อนใช้เล่นจริง

## Included

- Multiple tabs with retained WebViews across switching/resizing, duplicate/pin/reorder controls, close confirmation, and saved tab/history restoration.
- Real AndroidX WebKit profiles with names/colors and runtime capability checks; normal sharing inside one profile and isolation between supported profiles.
- Two-pane split view and four panes on qualifying large screens, adjustable dividers, pane selection and single-pane expansion.
- Gaming mode with a movable return control, optional screen-awake behavior, orientation preference, tab gesture and keyboard shortcuts.
- Three resource modes with Active / Background / Suspended / Unloaded / Disconnected states and explicit renderer recovery.
- Measured main-process RAM/CPU, WebView/tab counts, UI callback cadence and renderer-event information.
- Thai/English UI, dark/light/system appearance, HTTPS navigation, editable favorites, upload picker and explicit permission prompts.
- User-initiated GitHub release checks and APK checks for digest, package, newer version code and matching signing certificate.
- A controlled local test lab, automated build/device workflows, source code and architecture/security/build documentation.

The starter URL is [`https://www.wolvesville.com/?play`](https://www.wolvesville.com/?play), observed through the official website's browser-play control. Wut Browser is independent of Wolvesville. It does not modify game code or provide bots, macros, fingerprint evasion or anti-cheat bypasses.

This is the **v0.1.0 baseline**. The later AUTO/thermal adaptive-resource work is not included in this release.

## Verification and measured scope

[Corrected Actions run 48968717500](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48968717500) tested source `1f26ac68cc362e54413c23938d0af0d133d7319e` on Android 15 / API 35 with WebView **124.0.6367.219**. The ordinary suite's four skips were one unsupported profile-clearing API check and three upgrade methods intentionally run separately. Each separate seed/preflight/upgrade phase passed; no skip is counted as a pass.

The switching test retained live WebViews and document IDs through **400 switches total**. Measured main-process PSS during these short emulator runs was **210.32–215.77 MiB**, with CPU **83.64–109.34% on a one-core = 100% scale**. These figures include instrumentation overhead and exclude separate WebView renderers. They are not Wolvesville measurements, per-tab RAM, total game memory or a physical-device performance promise.

The upgrade check installed a higher version code using the same baseline source and debug signer. Before replacement, the fixture had **10 seconds of normal operation** and passed a separate fresh-process storage preflight. Cookies, localStorage, IndexedDB, CacheStorage and encrypted metadata survived that tested sequence. This does not guarantee the latest web-storage write survives an immediate process kill, and it does not establish a release-signed or later-feature migration.

Local release assembly and APK signature verification passed. Local JVM tests passed **11/11**. Release lint had **0 errors, 35 warnings and 1 hint**; warnings and remaining acceptance work are recorded in the test report. Physical-device sustained play and long-duration leak analysis remain outstanding.

## Install and update

Download the APK attached to the Release and compare it against the attached **`SHA256SUMS`**. A fresh build can have a different APK hash from a local candidate. Android asks before installation and may request permission for the source app.

The intended release signing certificate has this public SHA-256 fingerprint:

```text
ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71
```

The certificate fingerprint identifies the signer; it is not the APK file checksum. Release signing material is supplied through GitHub Secrets and is not committed to source. Debug artifacts have a different signing identity and may not update a release installation in place.

In-place updates require the same package and a compatible signing key. **Do not uninstall an installation whose browsing data you want to keep.** Installation may stop live gameplay; update between sessions.

## Known caveats

- Android Wolvesville sign-in, a completed match, real-game audio/WebGL/input and server reconnection have not been verified in this release.
- Profile isolation, complete clearing and tab muting depend on WebView capabilities. Complete profile clearing was skipped on the tested provider. Unsupported profiles are blocked rather than silently merged into the default session.
- Audio playback detection is unavailable through the chosen APIs; the UI reports that limit instead of inventing an activity indicator.
- `Suspended` uses per-view `onPause()` and does not guarantee that JavaScript, audio or sockets stop. Android can terminate the app even with Keep running enabled.
- Recovery restores saved metadata/history and persistent profile data, not a live JavaScript heap, active match or original WebSocket.
- Google/OAuth may require an external browser, whose cookies are not automatically transferred into Wut.
- Main-process diagnostics exclude separate renderers. UI callback cadence is not game FPS. The tests do not establish absence of memory leaks.
- Loaded profile deletion may finish only after a new app process. App-owned metadata/history is encrypted; WebView owns its separate databases. There is no cloud sync or profile export.
- Physical-device accessibility, input, uploads and permission flows need additional acceptance testing. There are no iOS/iPadOS or Windows builds.

[Build and installation](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/v0.1.0#readme) · [Detailed results](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.0/docs/TEST_RESULTS.md) · [Limitations](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.0/docs/LIMITATIONS.md) · [Security](https://github.com/thanawutmalirum29-creator/Wut-Browser/blob/v0.1.0/docs/SECURITY.md)
