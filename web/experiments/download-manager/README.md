# Owned Download Manager — source prototype

This experiment is separate from Wut Web's Vite bundle, Production website,
Android, and the Local Runtime Lab integration. It accepts only the two original
MIT-licensed Wut Hello packages already pinned in `../wasi-packages/catalog.mjs`.
It is not a general downloader, Android emulator, APK importer, or Roblox host.

## ภาษาไทย

ต้นแบบนี้เก็บรายการดาวน์โหลดและไบต์บางส่วนใน IndexedDB บนอุปกรณ์ผู้ใช้
ดาวน์โหลดได้เฉพาะโปรแกรม Hello สองรุ่นของ Wut ผ่าน URL ที่กำหนดไว้ในโค้ด
ไม่มีช่องรับ URL ภายนอก ไม่มีระบบเซิร์ฟเวอร์ประมวลผลเกม และไม่มีการส่งข้อมูลบัญชีเกม

ขั้นตอนจริงแยกกัน: สร้างรายการที่หยุดรอ → กดดาวน์โหลด/ทำต่อ → กดตรวจสอบ
SHA-256 และรูปแบบแพ็กเกจ → กดติดตั้ง → กดทดสอบรันคำสั่งใน Worker
การดาวน์โหลดสำเร็จไม่ใช่หลักฐานว่าติดตั้งหรือรันได้แล้ว หน้า UI แสดงผล stdout,
exit code และ Worker ID จากการรันจริงเท่านั้น ไม่ใช่ OS process ID

พัก/ยกเลิกใช้ AbortController และรอให้การอ่านข้อมูลกับธุรกรรมเก็บข้อมูลเสร็จ
ก่อนปล่อย Web Lock ของรายการ หากเซิร์ฟเวอร์ไม่คืนช่วงข้อมูลเดิม หรือ ETag
เปลี่ยน จะเก็บไบต์เดิมไว้แล้วแจ้งให้ผู้ใช้เริ่มใหม่เอง ไม่มีการต่อคนละไฟล์
การเริ่มใหม่และการลบต้องยืนยัน และกระทบเฉพาะรายการดาวน์โหลด ไม่ลบแพ็กเกจ
ที่ติดตั้งหรือโน้ตที่อยู่ในพื้นที่ข้อมูลเดิม

เปิดใหม่แล้วรายการที่เคยกำลังทำงานจะกลับเป็นหยุดรอเมื่อไม่มีหน้าอื่นถือ lock
ไม่เริ่ม fetch หรือ Worker อัตโนมัติ การปิดระบบปฏิบัติการ การล้างข้อมูลเว็บ
และการพักหน้าเบื้องหลังยังอยู่นอกการรับประกันของต้นแบบนี้

## Actual scope and bounds

- Two fixed same-origin JSON package URLs, 647 and 651 bytes. Their package and
  WASM hashes, capabilities, imports and outputs come from the unchanged owned
  catalog/validator. An arbitrary URL or uploaded program is not accepted.
- At most **16 durable jobs** per storage bucket. Each manager admits at most
  **4 operations**, with **1 active download** and at most 3 waiting downloads.
  The manual UI creates one manager per page. Other pages can download different
  jobs independently. These experimental safeguards do not set Android tab
  limits or claim a global OS resource budget.
- A native exclusive Web Lock names each job. Its callback promise covers queue
  wait, stream reads, committed partial writes, cancellation and cleanup. A
  second same-origin page cannot resume or delete a held job. This is cooperative
  storage-bucket coordination for trusted built-in code, not a security boundary
  against arbitrary same-origin scripts or a separate external cookie store.
- Every partial write checks the saved revision in a real IDB transaction.
  Stale writes abort. The stored byte count is the actual committed prefix;
  no estimated progress, speed, ETA, CPU, RAM or network latency is displayed.
- The per-request browser timer requests cancellation after 15,000 ms. Browser
  scheduling and OS suspension can delay delivery; it is not a hard CPU quota
  or a guaranteed background task deadline.

## HTTP resume contract

The first response must be an unredirected same-origin `200` with JSON content,
the exact catalog `Content-Length`, and no content coding except `identity`.
Compressed representations are rejected rather than confusing encoded range
offsets with Fetch's decoded stream bytes. The browser's forbidden
`Accept-Encoding` header is not modified.

An interrupted prefix can resume only with its saved **strong** ETag. The next
request sends `Range: bytes=<committed offset>-` and `If-Range: <saved ETag>`.
The response must be `206`, retain that exact strong ETag, give the exact single
tail `Content-Range`, and declare the expected remaining length. This narrow
prototype does not accept multipart responses, shorter subranges, HTTP-date
validators, or unspecified lengths. `Accept-Ranges` alone never proves support.

A full `200` response to a resume, a different/weak tag, or an inconsistent range
causes **RESTART_REQUIRED**. It does not append the response or silently issue a
new full request. Restart is a separately confirmed action with a revision check.
Download completion alone does not validate even a syntactically valid JSON
package. The separate Validate action checks the exact original bytes and owned
WASM interface; Install calls the existing `OwnedPackageStore.install` unchanged.

Installation and download metadata live in different databases. The installed
package transaction is the authority. A successful install is recorded before
manager close completes; these two databases are not advertised as one atomic
cross-database transaction. The UI separately reads the actual active installed
version. A different page changing that version causes the unchanged adapter's
explicit version check to fail rather than substituting another program.

## Interfaces

`DownloadStore` provides `create(version)`, `list()`, `get(id)`,
`patch(id, expectedRevision, patch)`, and
`deleteConfirmed(id, expectedRevision, confirmationId)`.

`DownloadManager` provides `enqueue(id)`,
`enqueue(id, {restart:true, expectedRevision})`, `pause(id)`, `cancel(id)`,
`validate(id)`, `install(id)`, `run(id)`, `recoverInactive()`, and `close()`.
Queue admission does not mean that a download finished. `waitForIdle(id)` returns
the observed completion/error of that admitted operation. Snapshot generations
belong to the manager; saved job IDs survive reopening. A previous execution
receipt is historical evidence, not a claim that a Worker remains running.

## Local use and qualification

From the repository root, run:

```sh
node web/experiments/download-manager/server.mjs
```

Open the loopback URL printed by that command. The server serves only the owned
allowlist, supplies strict CSP and byte ranges, and exposes no browser-accessible
fault-control route. It is a local development aid, not a deployed backend.
No service worker, PWA installation or offline app-shell claim is included here.

Host checks:

```sh
WUT_DOWNLOAD_HOST_EVIDENCE=/absolute/fresh/host-output \
  node web/experiments/download-manager/test-host.mjs
```

Actual browser qualification, using the repository's installed Playwright engines:

```sh
WUT_DOWNLOAD_EVIDENCE=/absolute/fresh/browser-output \
  node web/experiments/download-manager/test-browser.mjs
```

`WUT_DOWNLOAD_ENGINES=chromium`, `firefox`, or `webkit` selects an explicit lane.
Optional `WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE` and
`WUT_TEST_WEBKIT_EXECUTABLE` select an installed supported executable; the test
adds no browser security-disabling flags. Results remain in a fresh folder and
bind the source hashes that actually ran. Source review and host checks are not
substitutes for browser qualification.

The isolated local checkpoint on **13 December 2026 (Asia/Bangkok)** passed
33 host assertions and 299 browser assertions: 94 in each of Chromium 151,
Firefox 153 and Linux WebKit/WPE 26.5, plus 17 shared source checks. The first
browser run failed its strict Firefox console gate and remains preserved.
See [TEST_RESULTS.md](TEST_RESULTS.md) for the exact evidence, narrowly scoped
favicon repair, measured request deadlines, and qualifications. This local result
does not mean the experiment is deployed or has passed its future remote CI.

The HTTP fixtures deliberately hold, close, or send inconsistent responses from
the owned loopback server. They do not replace `fetch`, stream values, IDB data,
Web Locks, or Worker results with success mocks. Worker/transaction observations
wrap native calls and preserve their return values. Real browser-process reopening
is distinct from a guaranteed recovery after every OS crash/power loss.

Linux WebKit/WPE and desktop viewport checks are not physical Safari, iPhone,
iPad, or installed PWA qualification. Native hidden/pagehide delivery, storage
eviction, process-kill timing, and long-term large-file throughput require their
own evidence. The packages in this experiment are deliberately tiny.

## Primary technical references

Read on 13 December 2026 (Asia/Bangkok):

- [RFC 9110 §13.1.5: If-Range](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.5)
  defines matching validators and forbids weak ETags in that request field.
- [RFC 9110 §14: Range requests](https://www.rfc-editor.org/rfc/rfc9110.html#section-14)
  permits a server to ignore Range and defines the returned range metadata.
- [WHATWG Fetch](https://fetch.spec.whatwg.org/#http-network-fetch) defines
  abortable network fetching and handling of content codings in response streams.
- [Web Locks](https://www.w3.org/TR/web-locks/#api-lock-manager-request) defines
  `ifAvailable` and the callback promise lifetime. The implementation never uses
  `steal` or combines `ifAvailable` with an abort signal.

The strict tail/size/identity-coding rules above are deliberate prototype limits,
not claims that the HTTP standard disallows all other legitimate responses.
