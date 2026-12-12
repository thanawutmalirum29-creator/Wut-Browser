# Web v0.1.1 compatibility and owner diagnostics

This isolated development branch adds current-window context reporting, English/Thai Home Screen guidance, safe-area layout and an explicit owner-run diagnostic view. It has not been deployed or published. Existing production Web v0.1.0 and its release evidence are separate.

**Physical iPhone, iPad, installed iOS/iPadOS PWA and macOS Safari: NotTested.** A Linux Playwright WebKit result is not a Safari-device result. A Safari 16.4 build target is a syntax target, not a claim of tested compatibility with every release from that version onward.

ภาษาไทย: รุ่นพัฒนานี้เพิ่มคำแนะนำติดตั้งและหน้าตรวจที่เจ้าของอุปกรณ์เป็นผู้สั่งเอง ยังไม่ได้ทดสอบการติดตั้งจริงบน iPhone/iPad หรือ Safari บน Mac ผล WebKit บน Linux แยกจากผลอุปกรณ์จริง และยังไม่มีการเผยแพร่รุ่นนี้ขึ้นเว็บจริง

## What the app reports

| Observation | Meaning | What it does not establish |
|---|---|---|
| Browser tab | Current display-mode signal is `browser` | Whether another copy is installed elsewhere |
| App context observed | Current standalone/minimal-ui/window-controls-overlay signal, or the legacy standalone signal, is present | A successful physical-device installation test or a permanent OS icon |
| Fullscreen | Current document/display is fullscreen | Installation |
| Browser installation event | This document received the installation event | That this tab became a standalone window, or that an icon still exists later |
| App shell ready offline | The worker verified all exact owned shell assets | External games, accounts or arbitrary routes are available offline |

These are deliberately separate fields. [The display-mode API describes presentation](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/display-mode); fullscreen can also be entered by an ordinary page. Wut cannot inventory installed apps. The install button stays hidden unless a usable browser-supplied install-prompt event is available. A dismissed prompt is not reported as installed. [Browser prompt support and timing vary](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event).

## Add to Home Screen — owner action / เพิ่มไปยังหน้าจอโฮม

Open **Settings → iPhone / iPad: Add to Home Screen** for the full English or Thai guide. Open the real Wut URL in Safari, use its Share interface, then select Add to Home Screen. Depending on the device/OS menu, View More/More or Edit Actions may be needed to reveal it. If an Open as Web App option is shown, enable it and add the icon. Then launch from that icon and inspect Wut's current-window status.

เปิด **ตั้งค่า → iPhone / iPad: เพิ่มไปยังหน้าจอโฮม** ใช้ Safari เปิด URL จริงของ Wut แล้วเปิดเมนูแชร์ เลือกเพิ่มไปยังหน้าจอโฮม บางรุ่นต้องเปิด View More/เพิ่มเติม หรือแก้ไขการทำงานก่อน หากมีตัวเลือกเปิดเป็นเว็บแอป ให้เปิดแล้วเพิ่มไอคอน กลับหน้าจอโฮมและเปิดจากไอคอนนั้นเพื่ออ่านสถานะจริงใน Wut

These are instructions, not an imitation of Safari's installation UI. Wut does not add the icon itself. Apple documents the [iPhone flow](https://support.apple.com/guide/iphone/iphea86e5236/ios) and the [iPad flow](https://support.apple.com/guide/ipad/ipad8f1f7a29/ipados); menu wording and layout depend on the OS version. No install, notification or storage permission is requested merely by opening the guide.

## Layout and metadata

The launcher and dedicated diagnostic page declare a standalone-capable experience and an Apple touch icon. The manifest requests `standalone` display with `orientation: any`; it does not lock rotation. Viewport-fit is `cover`, and controls account for the browser-provided safe-area inset on all four edges. The app uses dynamic viewport sizing with a fallback and scrollable dialogs. It does not suppress pinch zoom or change browser security settings.

Safe-area CSS is derived from [WebKit's viewport and inset guidance](https://webkit.org/blog/7929/designing-websites-for-iphone-x/). Actual notch/status-bar/keyboard behavior still needs the physical-device checks below. No guessed device dimensions or UA-based installation claim are used.

## Owner-run diagnostics

Choose **Settings → Check this device**. The view opens within the same document, preserving the current install context and the existing split-pane documents. Return closes the view without recreating those panes. A separate `/diagnostics/` page is also built and included in the exact offline shell.

The page starts with context/layout observation only. It performs the following work only when the owner selects a control:

- **Run capability checks:** API exposure, an empty WASM compile attempt, a fresh challenged echo from a bundled same-origin Worker, creation/release of tiny WebGL1/2 contexts, and read-only approximate storage/persistence information.
- **Write owned test marker:** a small IndexedDB checkpoint and, when the window writing API is available, one OPFS file. It verifies the readback. This alone is not reopen proof.
- **Read saved test marker:** reads the existing checkpoints without recreating them. Reload or close/reopen first to test that boundary.
- **Remove only test marker:** deletes the one known IDB key and OPFS checkpoint. It does not delete a database, recurse through a directory, clear an origin, or clear browser cookies/caches. Unrecognized checkpoint data is retained and blocks mutation.
- **Ask browser for persistent storage:** makes the explicit request and records the actual result. If the browser has not answered after a five-second observation window, the report says `pending_browser_decision`; it does not assume denial or approval. Another owner observation reuses that pending request instead of opening another one. The owner may inspect the browser's permission UI and later run the read-only check.
- **Download local report:** creates a local JSON download. Nothing is uploaded automatically.

Reserved namespaces are the IDB database `wut-pwa-diagnostics-v1`, store `probes`, key `checkpoint`, and OPFS directory `wut-pwa-diagnostics`, file `checkpoint.json`. The diagnostic never reads game accounts, launcher records, browsing history, clipboard, external cookies, or other user files. It does not enumerate the device's installed applications. The downloadable report omits raw marker contents, full user-agent, renderer identity and external file names. It contains current CSS viewport/insets, API/probe outcomes, approximate origin quota rounded to MiB, and at most twenty document lifecycle observations.

API presence and completed work are different results. This branch retains `script-src 'self'`; a WASM compilation blocked by that policy is reported as `blocked_or_failed` with the API still present. WebGPU is presence only; SIMD is not probed and WASI is not bundled. A created GL context is not a rendered-frame, GPU-performance or game-compatibility result.

[WebKit's storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/) explains why quota is not guaranteed free capacity and why persistence is a browser decision. The diagnostic has no eviction bypass and is not a backup. OS suspension or process death can end live JavaScript; retained metadata or storage does not establish uninterrupted gameplay.

## Reproducible automated checks

From `web/`, use the pinned package lock:

```sh
npm ci
npm run build
npx playwright install chromium firefox
npm test
```

The added compatibility test defaults to Chromium and Firefox. To include a genuinely available Playwright WebKit installation, install that engine normally and run:

```sh
npx playwright install webkit
WUT_PWA_COMPAT_ENGINES=chromium,firefox,webkit npm run test:pwa-compat
```

`WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE` and `WUT_TEST_WEBKIT_EXECUTABLE` select an already-qualified binary. `WUT_PWA_COMPAT_EVIDENCE` selects the report directory. Launches use Playwright's default desktop test flags, with no additional flag to bypass TLS validation, origin/CSP checks or permission decisions. Every persistent test profile is newly created for this run and removed afterward; profiles, NSS databases and keys are excluded from evidence.

The suite tests real static output and headers, canonical HTML routes with real redirects, English/Thai guidance, invalid install-event handling, nine explicitly synthetic context classifications, same-document diagnostics with two live owned panes, responsive viewports, actual checkpoint read/write/reload/browser-process-relaunch, malformed-data protection, unrelated-data preservation and local report privacy. Offline proof removes interception, stops the listener and all sockets, loads the cached diagnostic, and requires a genuinely uncached request to fail. The Playwright offline toggle is recorded separately if it rejects navigation; it is never silently relabeled as success.

The existing storage, manual-update lifecycle, hosting and product suites remain required. The lifecycle suite keeps its real deadline, failed-install, concurrent-window and older-asset checks. This feature does not auto-activate an update or reload an existing game pane.

## Actual results and evidence

The first compatibility run exposed a Firefox persistence request that stayed pending; the UI now records that state after a bounded observation. It also recorded a WebKit offline-toggle navigation failure. Neither failed observation is discarded. The stopped-server control is an independent method and is described separately in the report.

The final local compatibility run used actual Chromium **151.0.7922.34**, Firefox **153.0**, and Linux Playwright WebKit/WPE **26.5**, with **237 assertions**: 72 Chromium, 76 Firefox, 64 WebKit, and 25 shared manifest/context checks. Chromium and Firefox completed real IDB plus OPFS checkpoint roundtrips and browser-process relaunch. WPE completed IDB roundtrip/relaunch but did not expose OPFS or the storage estimate/persistence APIs; these are reported unavailable. All three completed the Worker challenge. Firefox did not provide GL contexts in this headless environment; Chromium and WPE created them, without any rendering-performance claim. All three recorded CSP-blocked empty WASM compilation without calling the API unsupported.

| Suite | Actual local result | Scope |
|---|---|---|
| Compatibility | 237 assertions passed, three engines | Final built output; includes malformed IDB/OPFS preservation and the actual iPad instruction wording |
| Product | 124 assertions passed, Chromium/Firefox | Final built output; owned launcher/settings/split-pane behavior |
| Canonical hosting | 145 assertions passed, Chromium/Firefox | Final built output; exact SRI and offline shell on redirecting static host |
| Launcher storage | Seven cases passed in each of Chromium/Firefox | Unchanged storage module; concurrency, unknown/corrupt data and committed state |
| Manual PWA lifecycle | Passed in Chromium/Firefox | Unchanged PWA/context/worker sources; real timeout, failed update, concurrent documents and stopped-origin controls |

The final built shell is `78ff61a73b7fcaa82f10937a`. Reports and all allowlisted screenshots are in [the evidence manifest](evidence/pwa-v0.1.1-2026-12-12/manifest.json), with [acceptance and scope](evidence/pwa-v0.1.1-2026-12-12/acceptance.json), [exact runtime input hashes](evidence/pwa-v0.1.1-2026-12-12/runtime-inputs.json), [compatibility results](evidence/pwa-v0.1.1-2026-12-12/compat/pwa-compat-report.json), [product results](evidence/pwa-v0.1.1-2026-12-12/browser/browser-report.json), [hosting results](evidence/pwa-v0.1.1-2026-12-12/hosting/hosting-report.json), [PWA lifecycle results](evidence/pwa-v0.1.1-2026-12-12/pwa/pwa-lifecycle-report.json), and [storage results](evidence/pwa-v0.1.1-2026-12-12/storage/storage-report.json). The manifest SHA-256 is `f2530d441b34e07d9385ca8735a85903821c195d41d07e4374ff6e4c6bc520eb`.

Firefox's routed-offline lifecycle attempt and WPE's protocol-offline compatibility attempt failed and remain recorded; each passed its separate unrouted, stopped-origin control with an uncached negative. These method limits do not establish physical Safari behavior. Earlier failed development observations are retained in the historical subdirectory. No result here is a hosted release or completed main-branch CI gate.

Visual examples: [Thai install guidance in WebKit](evidence/pwa-v0.1.1-2026-12-12/compat/webkit-install-help-th.png), [390-pixel Chromium diagnostic view](evidence/pwa-v0.1.1-2026-12-12/compat/chromium-diagnostics-390x844.png), and [offline Thai diagnostic in Firefox](evidence/pwa-v0.1.1-2026-12-12/compat/firefox-offline-diagnostics-th.png). These are desktop-engine screenshots at controlled viewports.

## Physical acceptance still required

Use an owned device and the reviewed HTTPS deployment. Record model, exact OS/browser version, deployment/source/build, language and whether the window came from Safari or the Home Screen icon. Do not use a live game account for the initial checks.

1. Follow the actual Safari Home Screen flow in both languages. Launch from the icon and record the current display-mode/standalone observation. A menu instruction or desktop media-query fixture is not proof of this step.
2. Inspect portrait/landscape safe areas, address/input focus, the on-screen keyboard, visible dialog actions and orientation changes. Include iPad resizing/multitasking and keyboard/trackpad behavior when available.
3. Open two owned playground panes, switch settings/diagnostics and return. Compare actual document markers. Do not call a restored page the same live document.
4. Write the owned marker, close the installed app, reopen it and read without reseeding. Repeat after an actual app-shell update and, separately, after an owner-controlled process/OS restart. Record failures honestly.
5. After shell readiness, disable the device network and reopen the owned diagnostic/lab. Confirm an uncached owned route fails. No external game is expected to work offline.
6. Exercise the actual permission decision if offered. Record granted, declined, unavailable or still pending; never manufacture a permission grant for acceptance.
7. Remove the owned diagnostic marker and confirm unrelated owned sentinels remain. Preserve the evidence report and screenshots only after reviewing them.

The future feature sequence and additional storage/runtime gates are documented in [PWA_ROADMAP.md](PWA_ROADMAP.md).
