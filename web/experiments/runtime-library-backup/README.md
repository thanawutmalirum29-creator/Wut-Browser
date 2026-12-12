# Local Runtime Library backup — isolated prototype

This module passed local qualification on `feature/web-library-backup-prototype`;
its separate CI publication is being prepared. It is not part of the current 0.2.1 `f1a18ac265fb3e88b4ef7626` distribution. Source
started from the reviewed main-equivalent local `c00fc82` tree, after the
Coordinator timer-observer repair. Before publication it was fast-forwarded to
local `5741d48`, whose full tree matches actual main `31b0b62`; that checkpoint
adds only reviewed documentation and evidence. Android and the current release
are separate.

## ขอบเขตที่ทำจริง

ไฟล์สำรองเก็บเฉพาะรายการที่บันทึกไว้ใน Local Runtime Lab ได้แก่ instance ID,
profile ID, runtime/package/version ที่รองรับ, ชื่อ, revision และโน้ตของโปรไฟล์
ต้องบันทึกชื่อหรือโน้ตในคลังก่อนส่งออก ข้อความที่ยังค้างในช่องแก้ไขไม่อยู่ในไฟล์
ไฟล์ JSON อ่านเป็นข้อความได้ เก็บไว้ในที่ที่เจ้าของเลือก ไม่มีการส่งไปเซิร์ฟเวอร์

ไฟล์นี้ไม่รวม Cookies, บัญชีหรือ Session ของเว็บไซต์ภายนอก, ไฟล์โปรแกรม,
แพ็กเกจที่ติดตั้ง, heap หรือสถานะเกมสด และไม่ใช่ไฟล์สำรองของ Launcher/VFS/Orbit
การนำเข้าคืนเฉพาะข้อมูลรายการ ไม่ติดตั้งหรือรัน Worker ให้อัตโนมัติ

1. กดเตรียมไฟล์สำรอง แล้วกดลิงก์ดาวน์โหลดจริงที่ปรากฏ
2. เมื่อนำกลับเข้า เลือกไฟล์ JSON เพื่ออ่านและตรวจในเครื่องก่อน
3. ตรวจจำนวนรายการและ checksum ที่แสดง แล้วกดยืนยันนำเข้า
4. รายการเดิมที่ตรงทุกค่าจะคงเดิม รายการที่ยังไม่มีจะถูกเพิ่มพร้อมโน้ต
5. ถ้ารายการเดิมต่างกันแม้เพียงค่าเดียว หรือ profile ID อยู่ในรายการอื่น
   จะปฏิเสธทั้งชุดโดยไม่เขียนทับ ให้เก็บไฟล์สำรองเดิมไว้

## Format and validation

The schema-1 envelope has exactly `format`, `schema`, `rows` and `sha256`.
`format` is `wut-owned-runtime-library`. Rows are sorted by their ASCII UUID and
reconstructed with a fixed key order before hashing. The SHA-256 covers the
canonical **data payload** (`format`, `schema`, `rows`), not the full file which
contains that checksum. It detects accidental corruption; it does not authenticate
a sender or encrypt notes. Import always validates the fields even when a sender
has recomputed a valid checksum.

Input is bounded to 1 MiB before decoding, uses fatal UTF-8 decoding, exact JSON
field sets and the existing owned Library model. At most128 rows are accepted;
instance/profile UUIDs must be valid and individually unique. Labels, notes,
revision, supported package versions and fixed runtime/package IDs retain their
existing limits. There are no paths, URLs, executable bytes or credentials in
this schema. Data is rendered as text, never inserted as HTML.

## Atomic restore and concurrency

`RuntimeLibraryStore.restoreMissing` copies and validates the incoming values
before awaiting anything, then acquires native exclusive `ifAvailable` Web Locks
for all imported profiles in deterministic ID order. A lock conflict rejects the
operation and unwinds already acquired locks. It never stops a live runtime.
Browsers without Web Locks can export, but the UI refuses restore.

One native IndexedDB readwrite transaction covers both `instances` and
`profileData`. It reads and validates the complete current map, checks every
incoming identity/value and the combined record limit, and only then queues adds.
Any request error or transaction abort rolls back both stores. The result is
reported only by `transaction.oncomplete`. A concurrent writer is seen by the
serialized transaction; there is no stale pre-read followed by an unconditional
overwrite. Packages and other storage namespaces are untouched.

Export uses the existing single readonly transaction to capture definitions and
notes together. Exported values are a snapshot of committed data, not a promise
that later edits have been saved in that file. Restored identities/revisions are
preserved; a conflict is not silently resolved with new IDs or altered notes.

## Lifecycle and UI

Thai/English controls, explicit file inspection/confirmation and readable conflict
messages work locally. No Worker or fetch is required for backup operations.
The download Blob URL remains available for the explicit link action and is
released when replaced or on pagehide. Lifecycle generations prevent an old
asynchronous UI action publishing after navigation. Every native pageshow clears
any history-restored file selection and requires new inspection. A genuine
persisted pageshow also reopens the store and refreshes the saved list. This is not a guarantee against
OS eviction or forced termination. The IndexedDB transaction remains the atomic
storage boundary.

## Qualification status — 13 December 2026 (Asia/Bangkok)

| Gate | Actual result |
| --- | --- |
| Host format/input boundary | 67 assertions, including4 source checks; codec/schema/UTF-8/1MiB/128rows and valid-checksum-invalid-schema cases |
| Backup browser qualification | 282 assertions =86 per Chromium/Firefox/LinuxWebKit +24 shared source checks; actual05:01:46–05:02:03 |
| Existing Library regression | 644 assertions =209 per engine +17 shared source checks; unchanged harness, actual05:04:31–05:04:46 |
| Focused final layout | 895 assertions =290 per engine +25 shared source checks;24 TH/EN and viewport cases, actual05:14:05–05:14:11; native selected File and Document retained |
| First browser run | FAILED254, retained separately; WebKit restored a stale file selection on fresh-document history navigation |
| Separate GitHub CI | Prepared, not yet run at this source checkpoint |

[Complete evidence and source identities](evidence/README.md) retain original raw
reports, actual downloaded JSON files, native transactions/locks and both source
versions. Product `main.mjs` SHA256 is
`dec9481bcb8bfd4724d124ebc1571e7e724a74b4721b99dd3c5ed933027414fe`;
the shared Library store is
`3e878fe52484a06bc1b516447682a7f5cb27b63cfb2e207cb507bf63a67ecc90`.
The host was not rerun after the UI-only pageshow change because its exact codec
and model inputs remained unchanged. The original failure stays failed; the
repair clears the native file input on both fresh and persisted pageshow, with
no weakened assertion or changed timeout.

After the functional suite, code review found that the inline Library link needed
an explicit44-pixel minimum touch height. The only product change afterward was
that CSS rule. The focused layout run compares all24 earlier functional inputs:
23 are unchanged and only `style.css` differs. It used a native file chooser,
long owned filename, displayed full checksum and four desktop viewport sizes in
each language; all8 control targets measured at least44×44 CSS pixels, with no
horizontal overflow. [Separate layout evidence](evidence-viewport/README.md)
records that actual run without relabeling the282-assertion functional report
as a run against later CSS. The CI workflow runs both on the published source.

The backup suite used3 actual process launches per engine, a separate initially
empty browser profile, a native transaction abort after the first trusted add
success, real second-page Web Locks and two real IDB connections competing for
the final128th record. No Worker, package installation, upload, off-origin
request or unhandled page error occurred in the qualified backup run. The
separate Library regression still exercised actual2/4/8 Hello instances,
revision conflicts, clone and scoped deletion.

All observed history returns used a fresh document (`pageshow.persisted=false`).
The positive BFCache path remains **Not Tested**. Physical Safari/iPhone/iPad,
installed PWA, OS reboot/eviction/crash, durable live heaps and external-game
sessions also remain Not Tested. These results do not qualify current Production
integration, arbitrary APKs, game performance or the separate f1 duration gate.
