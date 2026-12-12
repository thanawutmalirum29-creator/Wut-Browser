# Wut Browser v0.1.0 — test results

**Report date:** 12 December 2026 (Asia/Bangkok). This report covers the **v0.1.0 baseline**, not the later adaptive-resource implementation.

**Result:** the corrected GitHub Actions run completed the Android build and controlled emulator checks. The ordinary Android suite reported **14 tests: 10 passed, 4 skipped, 0 failed**. Its separately invoked storage seed, fresh-process preflight and in-place upgrade verification each reported **1 passed, 0 skipped, 0 failed**. Local JVM verification passed **11 tests**. A signed release candidate was built and its APK signature verified.

**Evidence run:** [Actions run 48968717500](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48968717500), source commit [`1f26ac68cc362e54413c23938d0af0d133d7319e`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1f26ac68cc362e54413c23938d0af0d133d7319e). Device evidence is in the run's `android-device-test-evidence` artifact; build reports are in `build-reports-and-debug-apk`. Download artifacts while GitHub retains them.

[EVIDENCE_V0_1_0.json](EVIDENCE_V0_1_0.json) preserves the run/commit, downloaded artifact hash, exact counts and measurements, device/provider details, and selected evidence-file hashes in the repository without including player information or logcat.

These results establish controlled WebView behavior on the recorded emulator. **Wolvesville login and gameplay inside Wut Browser on Android remain unverified.**

## ภาษาไทย: ผลที่ยืนยันแล้ว

- Build ตัวแอปและชุดทดสอบสำเร็จ; Unit test ผ่าน 11 รายการ และสร้าง APK รุ่นทดลองที่เซ็นด้วยกุญแจ Release แล้ว
- Android CI ชุดปกติพบ 14 รายการ: **ผ่าน 10, ข้าม 4, ไม่ผ่าน 0** รายการที่ข้ามประกอบด้วย API ล้างโปรไฟล์ซึ่ง WebView รุ่นนี้ไม่รองรับ 1 รายการ และขั้นตอนอัปเดตที่ต้องรันแยก 3 รายการ
- ขั้นตอนเตรียมข้อมูล ตรวจข้อมูลหลังเริ่มโปรเซสใหม่ก่อนอัปเดต และตรวจหลังติดตั้งทับ **ผ่านแยกกันทั้ง 3 ขั้นตอน**
- ทดสอบ 1/2/4/8 แท็บ โดยสลับ 100 ครั้งต่อจำนวนแท็บ และตรวจว่า WebView กับเอกสารเดิมยังอยู่
- มีค่า RAM/CPU ที่วัดจริงจากกระบวนการแอปพร้อม instrumentation บน emulator; **ไม่รวม Renderer แยก และไม่ใช่ผลวัดเกม Wolvesville**
- การเก็บข้อมูลก่อนทดสอบอัปเดตปล่อยเว็บทดสอบทำงานตามปกติ 10 วินาที แล้วตรวจความคงอยู่ในโปรเซสใหม่ จึงไม่รับประกันข้อมูลเว็บไซต์ที่เพิ่งเขียนทันทีจะรอดจากการปิดโปรเซสฉับพลัน
- ล็อกอินอีเมล Wolvesville ที่ได้รับอนุญาตจนถึงล็อบบี้ได้ใน Chrome บนคลาวด์ แต่ **ยังไม่ได้ยืนยันการล็อกอินหรือเล่นแมตช์ใน Wut บน Android**

## Environment and build verification

| Item | Recorded value |
| --- | --- |
| Application / baseline version | `dev.wut.browser` / `0.1.0`, version code `1` |
| Minimum / target / compile SDK | 26 / 36 / 36 |
| Toolchain | JDK 21, Gradle 8.13, AGP 8.13.2, Kotlin 2.2.20 |
| AndroidX WebKit | 1.14.0; runtime feature support is checked separately |
| CI device | Android 15 / API 35, `sdk_gphone64_x86_64`, Google APIs x86_64 emulator, KVM, 4096 MiB configured RAM |
| Device fingerprint | `google/sdk_gphone64_x86_64/emu64xa:15/AE3A.240806.043/12960925:userdebug/dev-keys` |
| Installed WebView | `com.google.android.webview` 124.0.6367.219 |
| Core JVM tests | 8 passed; 0 failed/errors/skipped |
| Updater JVM tests | 3 passed; 0 failed/errors/skipped |
| Local debug lint | 0 errors, 36 warnings, 1 hint |
| Local release lint | 0 errors, 35 warnings, 1 hint |
| Local release assembly | `release-build.log`: `BUILD SUCCESSFUL in 3m 12s` |

The retained lint warnings include indirect feature-check recognition, dependency/configuration suggestions and accessibility-related view handling. They are not reported as resolved. Physical-device and accessibility acceptance remain necessary.

The examined local release candidate was `wut-browser-0.1.0.apk`, 12,180,909 bytes, with SHA-256 `2b6bcd92fe596e5998dad154c1f445024b06abfafb58645e3aa792f463e6440d`. `apksigner verify --verbose --print-certs` returned **Verifies**, with APK Signature Scheme v2 verification true and one RSA-4096 signer. Its public signing-certificate SHA-256 is:

```text
ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71
```

A fresh CI release build can have a different APK checksum. **The published Release's attached `SHA256SUMS` is authoritative for its downloaded APK.** The public certificate fingerprint identifies the signing identity; it is not the APK file hash. Device instrumentation below used debug-signed builds, not this release-signed candidate.

## Android execution results

The collector invokes the real `AndroidJUnitRunner` directly and preserves the installed app for evidence collection. `parse-instrumentation.py` reads test status records, treats assumption/ignored statuses as skips, and rejects failures or incomplete runner execution. An independent count of the retained raw records matches these summaries:

| Invocation | Tests | Passed | Skipped | Failed | Runner complete |
| --- | ---: | ---: | ---: | ---: | --- |
| Ordinary suite — `android-tests.json` | 14 | 10 | 4 | 0 | Yes |
| Upgrade seed — `upgrade-seed.json` | 1 | 1 | 0 | 0 | Yes |
| Same-version fresh-process preflight — `upgrade-preflight.json` | 1 | 1 | 0 | 0 | Yes |
| Higher-version package verification — `upgrade-verify.json` | 1 | 1 | 0 | 0 | Yes |

These are separate invocations. The three upgrade methods skipped in the ordinary suite subsequently ran in their required phases; they must not be described as four unsupported features or as ordinary-suite passes.

| Check | Result | Scope / evidence boundary |
| --- | --- | --- |
| Install, launch and render the owned fixture | **PASS** | Android test execution plus `controlled-test-screen.png` showing the local test page, rather than only a splash screen |
| 1/2/4/8 tabs, 100 switches per count | **PASS** | 400 switches total; live WebView references and fixture document IDs retained |
| Same-profile sharing / different-profile isolation | **PASS** | Cookies, localStorage, IndexedDB and CacheStorage markers; not a separate HTTP-cache benchmark |
| Per-profile complete clearing | **SKIPPED** | Required clearing API unavailable on this WebView provider |
| Split visibility and orientation retention | **PASS** | Engine visibility changes and portrait/landscape transitions preserved views/documents; not a four-pane visual or touch-accuracy assertion |
| Background/resume and synthetic memory pressure | **PASS** | Visible/protected tabs retained under the exercised trim callback; not an actual OS low-memory-killer event |
| Activity recreation and metadata restoration | **PASS** | Tab/profile/settings restoration; Activity recreation alone is not process death |
| Renderer termination and explicit recovery | **PASS** | Actual termination through AndroidX API; not an injected native renderer crash |
| Repeated close/open ownership | **PASS** | Engine ownership counts and remaining-tab retention; not proof of absence of memory leaks |
| Encrypted metadata/history roundtrip | **PASS** | Android Keystore and Bundle persistence |
| Tampered ciphertext preservation | **PASS** | Corrupt saved session was detected and not silently overwritten |
| Unsafe state-file identifiers | **PASS** | Invalid path-like identifiers rejected |
| Same-version process persistence | **PASS** | Separate preflight retained seeded website storage and encrypted metadata in a fresh process |
| In-place version-code upgrade | **PASS** | Actual `adb install -r`, version code 1 → 2, same debug signer and baseline source |
| Production/release-signer upgrade | **NOT TESTED** | APK signing verification is separate from exercising a release-signed upgrade |

### Upgrade test: what the pass means

The controlled fixture writes cookies, localStorage, IndexedDB and CacheStorage in a real isolated WebView profile. The seed deliberately remains alive for **10 seconds of normal operation** before the instrumentation runner ends its process. The preflight then opens the original version code `1` in a fresh process and checks all four stores plus encrypted tabs, profile assignment, settings and favorites. Only after that succeeds does the script build a higher version code and perform `adb install -r`.

The post-install verification recorded version code `2` and checked the same storage markers and metadata again. Both observation JSON files contain the expected fixture values. The version-code increment uses the **same v0.1.0 baseline source**; it is not evidence of migration to the later v0.1.1 adaptive implementation.

This establishes persistence after the tested normal-idle interval and package replacement on this provider. It does **not** prove that the latest Web Storage write survives an immediate kill, battery loss, storage failure or arbitrary future upgrade. WebView has no public wrapper-level synchronous flush for every localStorage/IndexedDB/CacheStorage operation. The normal-idle interval and successful fresh-process preflight are part of the result, not details to omit.

## Measured RAM and CPU

Source: `main-suite-metrics.json`, measured while exercising the owned local fixture. CPU uses the change in `Process.getElapsedCpuTime` divided by elapsed real time. Each interval covers 100 selections, UI-idle waiting and a 500 ms observation interval after switching. A single `Debug.MemoryInfo.totalPss` sample was then taken for each tab-count case.

| Fixture tabs | Switches | Measured interval | Process CPU time | CPU, one core = 100% | Process PSS | Process PSS, MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 4,017 ms | 3,360 ms | 83.64% | 218,347 KiB | 213.23 |
| 2 | 100 | 4,627 ms | 4,998 ms | 108.02% | 220,950 KiB | 215.77 |
| 4 | 100 | 4,408 ms | 4,499 ms | 102.06% | 215,363 KiB | 210.32 |
| 8 | 100 | 4,389 ms | 4,799 ms | 109.34% | 220,271 KiB | 215.11 |

**Scope:** the app/instrumentation process only, including test overhead and excluding separately hosted WebView renderers. Multiple busy app threads can exceed 100% on the one-core scale. These short emulator samples are neither total game memory nor per-tab memory estimates, steady-state gameplay CPU, peaks, capacity guarantees or statistically controlled comparisons. The nonmonotonic PSS values should not be interpreted as eight tabs needing less total memory than two.

After the upgrade phases, a separate rendered-fixture launch produced `dumpsys meminfo dev.wut.browser` main-process PSS of **144,358 KiB (140.97 MiB)** with one WebView reported. It is a separate post-test sample, not an additional switching benchmark. `cpu-after.txt` contains a system-wide reporting interval that does not provide a contemporaneous Wut process sample; its percentages are not used here.

No game FPS result is available. The in-app Choreographer value measures **UI callback cadence**, not presented frames, GPU time or Wolvesville FPS. Renderer memory totals, physical-device thermal/power behavior, and long-duration heap/leak measurements have not been established by this run.

## Real-game observation and remaining work

The official Wolvesville site's browser-play control led to `https://www.wolvesville.com/?play`. An authorized email sign-in reached the lobby in cloud Chrome during development. No player identity or credentials are retained in this report.

That confirms the observed website route and that Chrome session's sign-in. It does **not** verify Android WebView login, a played match, game-specific WebGL/audio/input, server reconnect, concurrent-session permission or sustained performance. Automated stress load stayed on the packaged fixture; no game-server stress test was performed.

Still unverified: physical low-end phones/tablets; 30/60/120-minute game sessions; real network loss/reconnection; actual OS low-memory killing; complete profile clearing on a supporting provider; external mouse/keyboard and accessibility acceptance; upload/camera/microphone/location user flows; native renderer crashes; release-signed package upgrades; and long-session leak behavior. See [LIMITATIONS.md](LIMITATIONS.md) and [TEST_PLAN.md](TEST_PLAN.md).

## Earlier attempts and corrections

The local host lacked KVM. Its software-emulated Android device timed out after **481.2 seconds** against a 480-second limit, before installation; zero local Android cases ran. The successful KVM CI results above supersede the earlier pending-device status, not that failed boot attempt.

[Earlier run 48967744359](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48967744359) had a passing ordinary suite but failed the package-upgrade localStorage assertion. Its original seed ended too soon to establish Web Storage durability. In addition, Gradle's connected-test runner removed the app before evidence copying, so that run's missing JSON, no-process memory output and splash image were not usable performance/render evidence.

The corrected run retained the storage assertions, added the normal-idle seed interval and independent fresh-process preflight, invoked AndroidJUnitRunner directly, and captured data before teardown. Its evidence-copy error files are empty, raw status records agree with the XML/JSON counts, and the rendered fixture screenshot is available. The correction improves the validity of the controlled test; it does not create a guarantee of immediate Web Storage durability.
