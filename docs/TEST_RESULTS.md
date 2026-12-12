# v0.1.0 test results

**Report date:** 12 December 2026 (Asia/Bangkok)

**Local result:** Android debug and instrumentation APKs built successfully; **11 JVM tests passed**; Android lint completed with no errors. **No Android instrumentation case executed in the local environment**, because its software-emulated Android device did not finish booting within the configured time limit. KVM-backed GitHub Actions device results are pending at this report's preparation and must be recorded separately below.

This report distinguishes compilation, JVM checks, a public website observation, and Android runtime validation. It does not treat an authored test or a successfully assembled APK as a device-test pass.

## ภาษาไทย: สถานะที่ยืนยันได้

- Build APK ตัวแอปและ APK ชุดทดสอบสำเร็จ ตรวจลายเซ็น APK debug ผ่าน
- Unit test ผ่าน **11 รายการ**: ระบบแกนกลาง 8 รายการ และตัวตรวจอัปเดต 3 รายการ
- Lint ไม่มี Error แต่ยังมี Warning 36 รายการและ Hint 1 รายการตามรายละเอียดด้านล่าง
- ตัวจำลอง Android ในเครื่องนี้บูตไม่สำเร็จภายใน 480 วินาที จึง **ยังไม่ได้ติดตั้งแอปหรือรันชุดทดสอบ Android ในเครื่องนี้**
- พบทางเข้าเล่น Wolvesville จากเว็บไซต์ทางการ และล็อกอินด้วยช่องทางอีเมลที่ได้รับอนุญาตจนถึงล็อบบี้ใน Chrome บนคลาวด์แล้ว ผลนี้ไม่ใช่การยืนยันการเล่นใน WebView ของ Wut บน Android
- **ยังไม่มีค่าการใช้ RAM/CPU/FPS ของแอปที่วัดได้จาก Android ในการทดสอบรอบนี้** ผลจาก CI หรืออุปกรณ์จริงต้องแนบแยก พร้อมรุ่นเครื่องและเวอร์ชัน WebView

## Local build environment and outputs

| Item | Recorded value |
| --- | --- |
| Application ID | `dev.wut.browser` |
| App version | `0.1.0`, version code `1` |
| Minimum / target / compile SDK | 26 / 36 / 36 |
| Java / Gradle / AGP | JDK 21 / Gradle 8.13 / AGP 8.13.2 |
| Kotlin / AndroidX WebKit | 2.2.20 / 1.14.0 |
| Successful local build log | `verified-build.log` — `BUILD SUCCESSFUL in 3m 44s`; 81 tasks, 14 executed and 67 up-to-date |
| Main debug APK | `app/build/outputs/apk/debug/app-debug.apk`; 18,786,701 bytes |
| Instrumentation APK | `app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk`; 474,417 bytes |

The successful verification invocation assembled both APKs and completed debug lint. An earlier `full-build.log` invocation ran the JVM tests but then failed lint on an API-27 Safe Browsing callback with minimum SDK 26. That API compatibility issue was corrected before the successful verification build. The earlier failed whole-build result is not described as a successful run.

### Exact local debug-artifact verification

| Artifact | SHA-256 |
| --- | --- |
| Local `app-debug.apk` | `750575848850d0b3f7a4a40fc81f1ce90d590d83d6f286466bd2687c94e458e0` |
| Local `app-debug-androidTest.apk` | `c2614464890c46242f0877aa3e32f760cf5b2a508f8717a96eeba0918b2a09d1` |

`apksigner verify --verbose --print-certs` on the main debug APK returned **Verifies**, with APK Signature Scheme v2 verification true and one Android Debug signer. The signer certificate SHA-256 is:

```text
2c07b6d02da6a345da0583b8f82e1d1885171321fe183359cdacc6e586dc18f8
```

These values identify the **local debug outputs examined for this report**, not a later independently built or release-signed APK. Use the published Release's own checksum/signature evidence for its downloadable assets. Successful package verification does not prove installation or rendering on an Android device.

## Result matrix

| Check | Status | Evidence and scope |
| --- | --- | --- |
| Android debug compilation/assembly | **PASS** | Successful build log and APK output metadata |
| Instrumentation-source compilation/assembly | **PASS** | `:app:assembleDebugAndroidTest` and generated test APK; runtime assertions were not executed locally |
| Main debug APK signature verification | **PASS** | `apksigner` exit 0; v2 signature verified |
| Core JVM tests | **PASS: 8/8** | `core/build/test-results/test/TEST-dev.wut.browser.core.BrowserPolicyTest.xml`; 0 failures, 0 errors, 0 skipped; 0.052 seconds |
| Updater JVM tests | **PASS: 3/3** | `app/build/test-results/testDebugUnitTest/TEST-dev.wut.browser.update.ReleaseUpdaterTest.xml`; 0 failures, 0 errors, 0 skipped; 0.058 seconds |
| Debug lint | **PASS with warnings** | `app/build/reports/lint-results-debug.xml`; 0 errors, 36 warnings, 1 hint |
| Fixture JavaScript syntax | **PASS** | `node --check` on `fixture.js`, `popup.js`, `sw.js` |
| Official Wolvesville play route | **OBSERVED in cloud Chrome** | Official site's browser-play control led to `https://www.wolvesville.com/?play` |
| Wolvesville permitted email sign-in | **OBSERVED in cloud Chrome** | Authorized sign-in reached the lobby; no match or Android WebView login claimed |
| Android install/launch | **NOT RUN locally** | Emulator boot timeout occurred before APK installation |
| 1/2/4/8 live WebViews and 100 switches per count | **NOT RUN locally / CI pending** | Android test compiled; JVM selection-model checks are a narrower result |
| Actual profile cookie/localStorage/IndexedDB/cache isolation and clearing | **NOT RUN locally / CI pending** | Feature-gated Android fixtures compiled |
| Split visibility and orientation instance retention | **NOT RUN locally / CI pending** | Engine-level Android tests compiled; visual acceptance remains separate |
| App background/resume and Activity recreation | **NOT RUN locally / CI pending** | Android tests compiled; Activity recreation is not OS process death |
| Secure SessionStore roundtrip/tamper behavior | **NOT RUN locally / CI pending** | Android Keystore instrumentation tests compiled |
| Synthetic critical-memory callback protection | **NOT RUN locally / CI pending** | Test exists; it is not an actual low-memory-killer event |
| Real renderer termination and explicit recovery | **NOT RUN locally / CI pending** | AndroidX renderer-termination test compiled; unsupported providers may skip |
| Repeated close/open ownership-count check | **NOT RUN locally / CI pending** | Does not by itself establish absence of a long-duration memory leak |
| Higher-version in-place APK upgrade/data preservation | **NOT RUN locally / CI pending** | Two-phase script builds/installs with the same debug signer; production signer remains separate |
| Real-game Android login/gameplay/audio/WebGL | **UNVERIFIED** | Cloud Chrome success is not equivalent Android evidence |
| Controlled network loss/reconnect | **UNVERIFIED** | No connected Android test session was available locally |
| Physical-device RAM/CPU/thermal behavior and long-duration leaks | **UNVERIFIED** | No representative physical-device run or heap/Perfetto study completed locally |

### JVM coverage

Core tests exercised HTTPS normalization and unsafe URL rejection; visible/active/pinned/keep-running protection; resource-mode thresholds; critical memory eligibility; clock rollback; stable pin/reorder behavior; and 1/2/4/8 **model** tabs with 100 selections. These do not construct real WebViews.

Updater tests exercised numeric semantic-version ordering, release/prerelease ordering, and rejection of APK URLs outside the exact HTTPS repository asset path. They do not prove that a real downloaded update was installed.

### Remaining lint output

| Lint ID | Count | Severity |
| --- | ---: | --- |
| `RequiresFeature` | 23 | Warning |
| `GradleDependency` | 2 | Warning |
| `ConfigurationScreenWidthHeight` | 1 | Warning |
| `UseKtx` | 7 | Warning |
| `ClickableViewAccessibility` | 3 | Warning |
| `AutoboxingStateCreation` | 1 | Hint |

Feature use is guarded through the engine's runtime capability checks, but lint does not recognize every indirect guard. The warnings are recorded rather than reported as absent. The clickable-view/accessibility and configuration warnings reinforce the need for physical-device and accessibility acceptance testing.

## Local emulator attempt

The host had no `/dev/kvm`. A software CPU-emulation attempt used Android Emulator `37.3.10-16970787`, Android 35 Google APIs x86_64 system image revision 9, 1,536 MiB configured RAM, SwiftShader graphics and an 800×1280 display at 160 dpi.

`attempt-summary.json` recorded a boot timeout after **481.2 seconds** against the 480-second limit. It recorded `apk_installed: false`, `android_test_cases_executed: 0`, and null RAM/CPU/FPS measurements. The supervisor stopped the emulator during cleanup. This is an infrastructure/boot limitation, not a failed application assertion, a successful installation, or a benchmark of Wut Browser.

## RAM and CPU report

There are no Android app-performance samples from this local attempt. No values are estimated or filled in for missing measurements.

| Scenario | Main-process PSS | Main-process CPU | UI callback cadence | Outcome |
| --- | --- | --- | --- | --- |
| 1 local fixture tab | Not measured | Not measured | Not measured | Android test not run locally |
| 2 local fixture tabs | Not measured | Not measured | Not measured | Android test not run locally |
| 4 local fixture tabs | Not measured | Not measured | Not measured | Android test not run locally |
| 8 local fixture tabs | Not measured | Not measured | Not measured | Android test not run locally |
| Wolvesville in Wut Browser | Not measured | Not measured | Not measured | Android game session unverified |

When device evidence becomes available, retain raw samples, durations and device/WebView versions. The instrumentation JSON uses actual `Debug.MemoryInfo.totalPss` and process CPU-time deltas. Main-process PSS excludes out-of-process WebView renderers; CPU is measured with **one logical core equal to 100%** and can exceed 100%. Instrumentation overhead is included. These are not total device utilization or whole-game memory estimates.

The in-app Choreographer metric is **UI frame-callback cadence**, not game FPS, actual presented-frame rate or GPU render time. A memory sample is not a memory-leak conclusion. See [TEST_PLAN.md](TEST_PLAN.md) for physical-device and extended measurement methods.

## GitHub Actions evidence — pending

The repository includes a KVM-backed Android emulator job in `.github/workflows/ci.yml`. **No completed run is cited in this section yet.** A configured workflow is not a completed test.

Before changing any pending row to passed, record the exact commit SHA, run URL, Android/WebView versions, test XML pass/fail/skip counts, device metric JSON and upgrade logs. Unsupported `MULTI_PROFILE`, clearing or renderer capabilities must remain explicit skips. CI engine tests and debug-signer upgrade tests must retain their scope; they do not automatically certify physical-device Wolvesville gameplay or production signing.

The Release's final evidence may append a completed CI run here. A later result should update only the checks it actually exercised.

## Initial KVM CI run — investigation record

Run [48967744359](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48967744359), source `9f71e4d60276d726f759e1485452a3e157916cb3`, executed on Android 15/API 35 with WebView `124.0.6367.219`. The build/unit/lint/APK job passed. The ordinary instrumentation suite reported **13 tests, 10 passed, 3 skipped, 0 failures**: profile-specific clearing was unsupported, and the two upgrade phases are intentionally invoked separately. The four tab-count cases each performed 100 switches without replacing their live WebViews/documents. Renderer termination/recovery, profile isolation, split/rotation, metadata recreation, encrypted-storage integrity and engine ownership checks passed.

The separate package-upgrade verification failed: its first Local Storage assertion read `null` after replacement. This remains a release gate until the corrected test is executed. A same-version process restart is being added before replacement to distinguish seed durability from update behavior; the four storage assertions are retained. The seed previously ended its instrumentation process shortly after writing browser storage, which is not an immediate on-disk durability guarantee.

The Gradle Unified Test Platform uninstalled the tested app before the post-test evidence copy (`deletePackageX` in logcat). As a result, the first JSON evidence file contains a missing-file error, the post-test memory output has no running process, and its screenshot shows only the launch splash. **Those files are not RAM/CPU measurements or a rendered-app screenshot.** The collector is corrected to run the real AndroidJUnitRunner directly, preserve installation/data, retain failure/skip statuses and collect evidence before the upgrade phase.

A later passing run must be identified explicitly below; this investigation record is not a substitute for it.
