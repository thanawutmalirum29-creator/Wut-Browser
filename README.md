# Wut Browser

**An experimental Android browser with more room for web games.**

Wut Browser uses Kotlin, Jetpack Compose, Android System WebView and AndroidX WebKit. Pages run on the player's device and connect to websites through Android's assigned network or an explicitly selected administrator-approved proxy. There is no Wut backend, remote browser, cloud gaming service, account system or telemetry endpoint.

The first target game is **Wolvesville**. The starting address is [`https://www.wolvesville.com/?play`](https://www.wolvesville.com/?play), reached through the official site's Play in browser control. Wut Browser is an independent project and is not affiliated with or endorsed by Wolvesville.

**Development version:** `0.1.3` (release acceptance pending; published downloads are listed below) · **Application ID:** `dev.wut.browser` · **Minimum Android:** 8.0 / API 26

[Releases and APK downloads](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases) · [Build and device test runs](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions) · [Test results](docs/TEST_RESULTS.md) · [Known limitations](docs/LIMITATIONS.md)

## โหมดเครือข่าย

รุ่น 0.1.2 ต่อจาก v0.1.1 ที่เผยแพร่แล้ว เพิ่ม **เมนู → เครือข่ายและตรวจการเชื่อมต่อ** ค่าเริ่มต้นทำตาม Android รวมถึง VPN และ Proxy ของระบบ เมื่อ WebView รองรับ สามารถใช้ HTTP Proxy ที่ผู้ดูแลเครือข่ายอนุญาตได้กับทุกแท็บและทุกโปรไฟล์ การตรวจ DNS/TCP/TLS ทำเมื่อกดตรวจครั้งละหนึ่งงาน มีเวลาและขนาดข้อมูลจำกัด ตัวเลขเวลาเป็นผลของการตรวจ ไม่ใช่ ping เกม

ข้อผิดพลาดของทรัพยากรย่อยไม่ทำให้แอปสั่งปิดหรือรีโหลดทั้งแท็บ ใบรับรอง TLS ที่ไม่ผ่านยังถูกปฏิเสธทุกครั้ง ไม่มี Cloud, Proxy สาธารณะของ Wut, การข้าม HTTPS หรือ direct fallback เมื่อ Proxy ที่เลือกใช้ไม่ได้ อ่าน [เทคโนโลยีและขอบเขต](docs/NETWORK_MODE.md) และ [ผลทดสอบ Network Mode](docs/NETWORK_TEST_RESULTS.md)

## ปรับให้เหมาะกับเครื่องสเปกต่ำ

รุ่น 0.1.1 เพิ่มโหมด **อัตโนมัติ** เป็นค่าเริ่มต้น ประเมิน RAM ที่เหลือ ความร้อน แบตเตอรี่ และ CPU ของกระบวนการแอป แล้วปรับงบ WebView พร้อมช่วงรอคืนระดับเพื่อลดการสลับไปมา รายการแท็บมีได้มากกว่าจำนวน WebView ที่โหลดอยู่ เปิดเมนูแท็บเพื่อกำหนด **แท็บเกม**; Wolvesville และเกมที่เปิดจากรายการโปรดได้รับการป้องกันเซสชัน เกมที่แสดงอยู่ไม่ถูกรีโหลดเพียงเพราะระบบปรับงบทรัพยากร

การลดคุณภาพฝั่งเบราว์เซอร์มีตัวเลือกลดเอฟเฟกต์ UI และขอหน้าจอ 60 Hz เมื่อระบบรองรับ ส่วนกราฟิกภายในเกมต้องใช้ตัวเลือกของเกมเอง แอปไม่แก้ JavaScript ของเว็บไซต์หรืออ้างว่าตั้ง FPS ของเกมได้ อ่าน [นโยบายประสิทธิภาพ](docs/ADAPTIVE_PERFORMANCE.md) และ [ผลทดสอบจริง](docs/TEST_RESULTS.md) เพื่อดูขอบเขตที่ตรวจแล้ว

## เริ่มใช้งานภาษาไทย

1. เปิดหน้า **Releases** ดาวน์โหลด APK และอ่านชนิดการเซ็นไฟล์กับข้อจำกัดของรุ่นนั้นก่อนติดตั้ง อนุญาตการติดตั้งจากแหล่งนี้เมื่อ Android ถาม
2. เปิด Wut Browser เพื่อเข้าหน้าเล่น Wolvesville ใช้ช่องทางเข้าสู่ระบบที่เว็บไซต์รองรับ การเข้าสู่ระบบผ่านเบราว์เซอร์ภายนอกจะไม่ย้ายคุกกี้กลับเข้าโปรไฟล์ Wut โดยอัตโนมัติ
3. กด **+** เพื่อเปิดแท็บใหม่ กดค้างบนแท็บเพื่อทำสำเนา ปักหมุด ย้าย เปลี่ยนโปรไฟล์ หรือจัดการทรัพยากร
4. แท็บใหม่ใช้โปรไฟล์อิสระเป็นค่าเริ่มต้นเมื่อ WebView รองรับ เปิด **เมนู → โปรไฟล์เบราว์เซอร์** เพื่อตั้งชื่อ เปิดโปรไฟล์ที่ปิดเก็บไว้ หรือล้าง/ลบเฉพาะโปรไฟล์ การปิดแท็บเก็บข้อมูลโปรไฟล์ไว้; หน้าต่างย่อยของเว็บไซต์ใช้โปรไฟล์ของแท็บต้นทาง หากไม่รองรับ แอปแสดงข้อจำกัดและให้เลือก Default ร่วมกันโดยตรง
5. ใช้ **แบ่งหน้าจอ** เพื่อเลือกสองแท็บ หรือสี่แท็บบนจอใหญ่ที่ผ่านเงื่อนไขหน่วยความจำ ลากตัวแบ่งเพื่อปรับขนาด แตะหน้าต่างเพื่อเลือกควบคุม
6. เข้า **โหมดเกม** เพื่อซ่อนเครื่องมือ ลากปุ่ม **W** เพื่อย้ายตำแหน่ง และแตะเพื่อกลับสู่เบราว์เซอร์ ปัดแถบเล็กด้านล่างเพื่อสลับแท็บ

สำหรับการทดสอบหลายแท็บ ให้ใช้ **เมนู → เปิดเว็บทดสอบในเครื่อง** ซึ่งไม่ส่งโหลดไปยังเซิร์ฟเวอร์เกม ห้ามใช้หลายแท็บหรือหลายโปรไฟล์เพื่อสมรู้ร่วมคิดหรือฝ่าฝืนกฎของเกม

**ข้อจำกัดสำคัญ:** Android อาจพักหรือปิดแอปได้ แม้เปิด “คงการทำงาน” การกู้คืนหลังโปรเซสถูกปิดจะคืนรายการแท็บและข้อมูลที่บันทึกไว้ ไม่สามารถคืน JavaScript หรือการเชื่อมต่อเกมเดิมได้ทั้งหมด ตัวเลขเฟรม UI ในหน้าประสิทธิภาพไม่ใช่ FPS ของเกม อ่านรายละเอียดใน [ข้อจำกัด](docs/LIMITATIONS.md)

## Implemented in this preview

| Area | Behavior |
| --- | --- |
| Websites | HTTPS navigation, editable/reorderable favorites, JavaScript and DOM storage enabled, user-initiated popups, upload picker and explicit permission prompts |
| Network | Android system routing/VPN; feature-gated app-wide authorized HTTP proxy; on-demand bounded DNS/TCP/CONNECT/TLS diagnostics; scoped WebView error reporting |
| Tabs | Multiple live WebViews; switching and resizing reuse existing instances; duplicate, pin, reorder, close protection, last-session metadata and navigation-history restoration |
| Profiles | Independent new tabs behind `MULTI_PROFILE`; durable tab/profile mapping; rename and reopen retained profiles; intentional same-profile/popup sharing; scoped clearing and exact pending deletion with honest capability gating |
| Split view | Two panes on phones/tablets; four panes on qualifying large screens; draggable proportions, pane focus, tab selection and expand-to-single-pane |
| Gaming mode | Compact movable return control, optional screen-awake setting, orientation preference, bottom-handle tab gesture and keyboard shortcuts |
| Resources | Active / Background / Suspended / Unloaded / Disconnected states, five resource modes with AUTO default, thermal/RAM adaptation, lazy resident views, protected game tabs and explicit renderer recovery |
| Diagnostics | Measured main-process RAM/CPU, available system RAM, thermal/battery state, WebView budgets, tab-state counts, UI callback cadence, WebView version and renderer events |
| Updates | User-initiated GitHub release check, APK download, digest/package/version/signer checks and Android's installation confirmation |
| Appearance | Dark/light/system themes, Thai/English/system language, phone tools at the bottom and tablet tabs at the top |

These describe implemented behavior, not a promise of compatibility with every game or Android provider. WebSocket, Canvas, WebGL, audio, IndexedDB and service-worker behavior depends on the installed WebView, device and website. No game scripts are rewritten, and no JavaScript bridge is exposed to game pages.

## Build

Install **JDK 21**, Android SDK Platform **36**, Build Tools **36.0.0**, and Android SDK command-line/platform tools. Set `ANDROID_HOME` to your SDK directory, or put `sdk.dir=/absolute/path/to/Android/sdk` in an untracked `local.properties` file. Accept the Android SDK's licenses using its normal setup flow.

```sh
git clone https://github.com/thanawutmalirum29-creator/Wut-Browser.git
cd Wut-Browser
chmod +x gradlew scripts/*.sh
./gradlew :core:test :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

On Windows use `gradlew.bat`. The checked-in wrapper downloads Gradle **8.13** and verifies its distribution checksum. The project pins AGP **8.13.2**, Kotlin **2.2.20**, Compose BOM **2025.10.01**, and AndroidX WebKit **1.14.0**. Feature checks, not the library dependency alone, determine whether a device supports profiles and audio muting.

The debug APK is written to:

```text
app/build/outputs/apk/debug/app-debug.apk
```

Install on a connected test device:

```sh
adb devices
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The `-r` option requests an in-place update. Android requires a compatible signing identity; a locally built debug APK cannot replace an installation signed with an unrelated key. Do not uninstall an installation whose browsing data you need to keep.

## Test

The bundled lab uses `WebViewAssetLoader` at `https://appassets.androidplatform.net/test/index.html`; this address is served inside the app. Stress tests must use it instead of a public game server.

```sh
./gradlew :app:assembleDebugAndroidTest :app:connectedDebugAndroidTest
# Collect device/provider information, test results, measurements and upgrade evidence:
bash scripts/device-tests.sh
```

The device suite covers tab counts of 1/2/4/8, 100 switches at each count, document/WebView identity, supported profile storage isolation and clearing, resize/orientation/lifecycle transitions, renderer termination and recovery, secure persistence, and an in-place upgrade fixture. Feature-dependent tests can be skipped on unsupported providers. A listed test or a successful build is not evidence that a device test passed.

See [TEST_PLAN.md](docs/TEST_PLAN.md) for precise acceptance checks and [TEST_RESULTS.md](docs/TEST_RESULTS.md) for the recorded execution outcomes. Physical-device gaming performance, network recovery and long-duration leak analysis require their own evidence.

## Continuous integration and signing

`.github/workflows/ci.yml` runs unit tests, lint, debug APK assembly, the full canonical API37.0 emulator suite with required real profile capabilities, and a focused API35 regression lane. Web-only changes are excluded from Android automatic CI. It retains reports and explicitly labelled debug APK artifacts.

`.github/workflows/release.yml` builds a version tag using a dedicated signing key supplied through **GitHub Secrets**. It refuses to publish when signing secrets are absent. See [UPDATES.md](docs/UPDATES.md) for exact secret names, verification rules and release instructions. No signing key or password belongs in the repository.

The supported update path keeps the same application ID, signing certificate and WebView profile identifiers. An update can stop live gameplay; installation is always initiated by the user.

## Controls

| Control | Action |
| --- | --- |
| Long press a tab | Tab management menu |
| Tap a split pane | Select the pane for browser controls |
| Drag a split divider | Resize existing panes |
| Drag / tap **W** | Move the floating control / leave Gaming mode |
| Swipe the small bottom handle | Previous/next tab in Gaming mode |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next/previous tab |
| `Ctrl+T` / `Ctrl+W` / `Ctrl+R` | New tab / request close / reload |
| `F11` / `Esc` | Toggle Gaming mode / leave full screen |

WebView forwards ordinary mouse, keyboard and touch events to the site. Game-specific input behavior still requires device testing.

## Documentation

- [Independent Sessions and evidence requirements](docs/INDEPENDENT_SESSIONS.md)
- [Thai project handoff and release status](PROJECT_STATUS.md)
- [Architecture and lifecycle](docs/ARCHITECTURE.md)
- [Security and data boundaries](docs/SECURITY.md)
- [Limitations and unverified behavior](docs/LIMITATIONS.md)
- [Test plan](docs/TEST_PLAN.md)
- [Test results](docs/TEST_RESULTS.md)
- [Update/signing contract](docs/UPDATES.md)

The core model and policy module is separate from Android adapters to support future platform work. There are currently **no iOS, iPadOS or Windows builds**, and `core` is a Kotlin/JVM module, not an existing Kotlin Multiplatform implementation.
