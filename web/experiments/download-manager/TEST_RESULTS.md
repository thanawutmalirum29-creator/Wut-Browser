# Download Manager — local qualification checkpoint

Date: **13 December 2026, Asia/Bangkok**. This is a source prototype on
`feature/web-download-manager-prototype`, based on the qualified Library
checkpoint `305079c5893dda4e780c69a620537ca72cd0648e`. This module checkpoint adds
only `web/experiments/download-manager/`. It does not change production sources,
parent package/Worker modules, dependencies, Android or an existing workflow.
Remote CI can be added in a separate reviewed commit; it is not claimed here.

## ผลที่ตรวจจริง

ต้นแบบผ่าน Host 33 ข้อ และการทดสอบเบราว์เซอร์ 299 ข้อ โดยใช้ Chromium,
Firefox และ Linux WebKit/WPE จริง เปิดโปรเซสใหม่สองครั้งต่อเอนจิน และรัน
โปรแกรม Hello ที่โครงการเป็นเจ้าของสองรุ่นผ่าน Worker จริง ไม่ได้ดาวน์โหลด
หรือทดสอบเกมภายนอก ไม่ได้พิสูจน์การรัน APK, Roblox หรือ Android ในเว็บ

ทดสอบการพักหลังเขียนข้อมูล 128 ไบต์ การทำต่อด้วย Range/If-Range และ ETag เดิม
การตัดการเชื่อมต่อจริง การปฏิเสธข้อมูลคนละรุ่น การเขียนพร้อมกันใน IndexedDB
การกันสองหน้าแก้ไขรายการที่ถือ Web Lock และการเปิดเบราว์เซอร์ใหม่โดยไม่เริ่ม
ดาวน์โหลดหรือรันคำสั่งเองแล้ว ข้อมูลแพ็กเกจที่ติดตั้งกับโน้ตเดิมยังตรงกัน
หลังข้อผิดพลาดที่ทดสอบและหลังลบเฉพาะรายการดาวน์โหลด

รอบแรก **ไม่ผ่าน** เพราะ Firefox พยายามโหลด `/favicon.ico` ซึ่ง CSP ปฏิเสธ
จึงเพิ่มไอคอน SVG เดิมของ Wut ผ่าน URL เฉพาะที่อนุญาต ไม่มีการผ่อนเกณฑ์
Console หรือเปลี่ยนโค้ดดาวน์โหลด/Storage/Lock/ตัวจับเวลา แล้วทดสอบสามเอนจินใหม่
หลักฐานทั้งรอบแรกและรอบสุดท้ายเก็บไว้ใน `evidence/`

## Counts and raw timing

| Gate | Actual result | Evidence |
| --- | --- | --- |
| Host contracts and pinned owned-package validation | PASS 33 | `evidence/host-report.json` |
| First browser run | **FAILED**, 297 assertions completed: Chromium 94, Firefox 93, WPE 94, plus 16 source checks | `evidence/initial-failed/report.json` |
| Final browser run | PASS 299: 94 per engine plus 17 shared source checks | `evidence/browser-report.json` |
| Browser processes per engine | Two persistent-context launches with the same temporary profile, separated by actual context/browser shutdown | Final raw `launches`, `coldBefore`, `coldAfter` |
| Successful owned command executions | Two native Workers per engine, each with trusted prepared/started/result messages and one termination call | Final raw `nativeWorkers` |
| Unexpected page errors, off-origin requests and non-GET requests | Zero per engine | Final raw engine arrays |
| Unexpected console errors / CSP violations | Zero per engine in final run | Final raw `console` and `expectedNetworkErrors` |

Final run: **04:24:58.929–04:25:59.525 Bangkok**, or
`2026-12-12T21:24:58.929Z`–`2026-12-12T21:25:59.525Z` in the raw receipt.

| Actual engine | Version | Host monotonic elapsed for the unchanged 15,000 ms request timer | Browser monotonic elapsed |
| --- | --- | --- | --- |
| Chromium | 151.0.7922.34 | 15,005.383 ms | 15,005.800 ms |
| Firefox | 153.0 | 15,013.865 ms | 15,016.000 ms |
| Linux WebKit/WPE | 26.5 | 15,024.663 ms | 15,026.000 ms |

These are timer/cleanup observations for a deliberately held owned HTTP response,
not game latency, throughput, CPU usage or a guaranteed deadline when the OS
suspends the browser. The test proves the actual response was closed, the saved
prefix remained, and a later explicit resume completed.

Chromium and WPE each emitted one native network error while the fixture really
closed an unfinished response. Those messages remain in the raw receipt and are
accepted only during `actual-network-break`, for the exact owned package URL and
the native `Failed to load resource:` prefix. Firefox emitted no console errors
in the final run. No general console-error suppression was added.

## Behavior covered

- Actual UI create → partial download → pause → exact `206` continuation →
  SHA/interface validation → installation → native Worker execution for v1;
  separately confirmed restart and execution for v2.
- One active download with four admitted operations; a fifth admission fails
  without adding work. Cancelling a queued job starts no HTTP request. Cleanup
  releases its slot and native lock. Sixteen saved rows are an atomic storage
  bound for this experiment, not an Android tab limit.
- Two owned pages contend for the same native job lock. The second cannot resume
  or delete that job. A synchronous lock observer closing the manager does not
  admit a late fetch or leak a lock.
- Two real IDB transactions write the same revision. Exactly one commits and one
  aborts on stale revision. Mutable byte inputs are copied by the store.
- `200` after a Range request, changed strong ETag, wrong `206` ETag, and wrong
  `Content-Range` require explicit restart; old and new bytes are never appended.
  The old prefix is preserved and no automatic replacement request is issued.
- A syntactically valid but changed package fails its SHA check; a declared-size
  mismatch fails before bytes are committed. Neither changes the installed
  package or its separate application note.
- An actual broken socket preserves the committed 128-byte prefix; explicit
  resume sends that exact offset. A partial response lacking a strong ETag
  requires restart rather than pretending it is resumable.
- Actual browser-process shutdown and reopen preserve partial bytes/ETag,
  installed package bytes and the independent note. Previously active rows become
  paused when their native lock is available. Reopen starts no package fetch or
  command Worker; a subsequent real UI click resumes the saved range.
- Scoped deletion removes exactly one download row. Other rows, installed bytes
  and the application note are compared exactly before/after.
- Actual external CSS, desktop control geometry and English UI were inspected;
  the test also exercises the real Thai/English language control. Chromium and
  Firefox screenshots are retained. WPE's optional screenshot is omitted because
  the previously verified Playwright screenshot helper injects inline styles
  under strict CSP; functional/UI assertions and the strict console gate remain.

## First failure and narrow repair

The first receipt has SHA-256
`233df5d87829b6533daabbaddab2e77d34812adb0b7297a7ae177e5242197549`.
Firefox reached 93 assertions, then failed the unchanged unexpected-console gate
with three native `FaviconLoader.sys.mjs` messages for `/favicon.ico`. The first
run is preserved as failed; behavioral progress alone was not called a pass.

The repair adds the existing original Wut SVG (310 bytes, SHA-256
`cfec182dd3b1b7bb024539a265c774ca0c975021ccc6d163aaee550c5a0f177b`),
an explicit HTML icon link, its MIME/allowlist entry, and one exact loopback icon
URL in CSP. It does not permit arbitrary self-hosted images, data URLs, inline
styles, external origins, or relaxed browser flags. The core manager/model/store,
test cases and requested 15-second deadline are unchanged between runs.

Final receipt SHA-256:
`bbc97512c7aace78db6068fbae6445992cb18c2edb77e465ab917fd853afbf30`.
The source-bound manifest checks all 17 runtime/test inputs against the current
files and preserves both original source freezes. The first source is fully
reconstructable: seven unchanged files remain at their normal module paths;
the historical README, HTML and server are copied under `initial-failed/source/`.

## Limits and next gates

This is local qualification of two tiny owned packages (647 and 651 bytes).
It does not qualify large-file downloads, general URLs, external games, physical
Safari/macOS/iPhone/iPad, installed PWA behavior, offline app launch, background
downloads, every process-kill timing, storage eviction or power loss. Native
`pagehide`/hidden-event delivery was not directly exercised. No RAM/CPU/FPS/GPU
or throughput improvement is claimed.

Download metadata and the installed package use separate IDB databases; the
installed-package transaction is authoritative, with no cross-database atomicity
claim. Web Locks coordinate trusted same-storage-bucket pages, not third-party
cookies or adversarial same-origin code. Saved execution receipts are historical
results; no live Worker is restored by reopening.

Remote branch publication, dedicated CI and any later integration require their
own reviewed evidence. This module checkpoint does not deploy the experiment or
change the released launcher.
