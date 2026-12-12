# Original x86 guest — isolated source prototype

This experiment runs **one original Wut 16-bit counter program** on the pinned
upstream v86 CPU, locally in the user's browser. It is separate from the released
launcher, Local Runtime Lab, Android, dependencies and deployment workflows.
It accepts no program, disk, APK, URL or snapshot uploads. It is not Android,
Roblox, Windows, a GUI desktop, a graphics runtime or a general virtual machine
service. No third-party operating-system or BIOS image is included.

## ภาษาไทย

ต้นแบบนี้รันโปรแกรมตัวนับที่ Wut เขียนเองบน CPU x86 จำลองจริง โปรแกรมอ่าน
คำสั่งผ่าน UART: `I` เพิ่มค่าแบบวน 0–15, `Z` ตั้งเป็นศูนย์ และ `Q` พิมพ์ค่า
ตัวนับอยู่ในหน่วยความจำ guest ที่ตำแหน่ง `0x500` ข้อความมาจาก guest จริง
ไม่ใช่ JavaScript เปลี่ยนตัวเลขแทนการรัน โปรแกรมใช้ PIC/UART interrupt
เพื่อปลุกจาก `HLT` ระหว่างรออินพุต แต่ยังไม่มีผลวัด CPU Usage หรือการประหยัดพลังงาน

เปิดได้สอง guest ในหน้านี้ แต่ละตัวมี Worker และหน่วยความจำ guest ของตัวเอง
ข้อจำกัดสองตัวเป็นขอบเขตทดลอง ไม่ใช่จำนวนแท็บ Android ปุ่มพักเรียก `stop()`
ของ emulator และทำงานต่อด้วย `run()` ส่วนปิดจะ terminate Worker ของ guest นั้น
โดยไม่ปิดอีกตัว ไม่มีการบังคับตั้งค่ากราฟิกเกมหรือระบบปฏิบัติการ

ให้พัก guest ก่อนเก็บ/คืน snapshot ข้อมูลนี้มาจาก `save_state()` จริงและคืน
ด้วย `restore_state()` โดยเก็บได้หนึ่งชุดต่อ guest ในหน่วยความจำของหน้านี้
เท่านั้น การปิด guest หรือโหลดหน้าใหม่ทำให้ snapshot หาย ปุ่มดาวน์โหลดรายงาน
ส่งออกเฉพาะผลสังเกตและ metadata ไม่ใช่ snapshot หรือไฟล์บันทึกเกมถาวร

หน้าจอระบุขนาด guest memory 8 MiB, VGA 2 MiB และดิสก์เปล่าที่สร้างเอง 1 MiB
ตามค่าที่ตั้งให้ emulator ไม่ใช่ RAM ของโปรเซส เบราว์เซอร์ หรือเกมที่วัดจริง
ไม่แสดงค่า FPS, GPU usage, ping หรืออุณหภูมิที่ไม่ได้วัด

## Source and binary provenance

Pinned upstream prerelease commit:
[`3d290f2fcdde31e41a70374fc87fc6ba19bc6849`](https://github.com/copy/v86/tree/3d290f2fcdde31e41a70374fc87fc6ba19bc6849).
The three original release files remain byte-identical to the initial inventory:

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `vendor/libv86.mjs` | 360,167 | `65891be1bf55be4f6d77e29e0aedd3c661c723916063620b14432d321cbba1c9` |
| `vendor/v86.wasm` | 1,994,187 | `89743e8a7cceb91f8a702b0bd84b975711e7feacff7803f577cde3cb4087502a` |
| `vendor/v86-fallback.wasm` | 2,026,913 | `bf0ad6785498c743803117ac2d2f780d1d193afe98627e353cc91a9ac736bfd2` |
| Original `owned-counter.rom` | 65,536 | `87d07d6a60b52727f051faa131a9e8bebe6c5d78385fcb95d03d8b89a12accff` |

The original guest contains 228 bytes of 16-bit code, its reset far jump and
padding. `node build-guest.mjs --check` compares its reproducible output to the
pinned ROM. There is no third-party BIOS code in that ROM. Its license and the
Wut wrapper/UI license are in `LICENSE.OWNED.txt`.

Each guest Worker reads only fixed same-origin ROM/WASM paths, limits streamed
bytes to the pinned length, checks SHA-256, then compiles/instantiates the actual
CPU. A native CompileError on the primary verified WASM permits the separately
pinned upstream fallback; an HTTP or hash failure does not silently substitute
another file. Actual observations identify the selected backend/hash.

The JavaScript library is a static module import. Its exact bytes are checked
by the local allowlist server and source-bound qualification; **the browser does
not perform a separate SHA check before that static JavaScript import**. No
claim that every imported script has a browser-side digest gate is made.

## Documented configuration and the original restore failure

The first real Node probe booted, accepted `IIQ`, read the actual guest byte `2`,
and saved a 3,202,592-byte state. It then **failed** inside upstream PCI restore
at `original_bar`. That report and its original probe/diagnostic remain under
`research/first-node-probe/`. The diagnostic inspected upstream private PCI
objects **read-only** to identify the fault; production code never accesses or
modifies those private objects.

Pinned upstream `src/ide.js` defines primary BAR entries only when a primary
device exists; `src/pci.js` restores I/O BARs without checking for an undefined
entry. The initial no-`hda` configuration exposed undefined primary BAR0/BAR1.
The legitimate fix is the documented `hda: {buffer: new ArrayBuffer(1048576)}`
option, a generated zero-filled owned device fixture. It initializes the primary
IDE channel. The original firmware does not read or boot that disk. No vendor
patch, private-state edit or artificial restore result is used.

The separate actual Node probe in `research/hda-node-probe/` passed native
save/restore with that configuration: guest `2 → 3 → restore 2`, then a fresh
second emulator restored the same state and accepted `I → 3` while the first
guest remained `2`. Its actual snapshot was **4,382,676 bytes**. This is a Node
feasibility result, not browser, OS/game or physical-device qualification.

The public APIs used are `run`, `stop`, `save_state`, `restore_state`,
`serial0_send`, `read_memory`, `get_instruction_counter`, `is_running`, and
event listeners. The saved state uses the same pinned version and constructor
options; arbitrary or foreign snapshots are not accepted. The browser UI only
restores the last snapshot produced by **that same live guest**. The fresh-second
restore is separate Node evidence, not a browser UI feature.

## Lifecycle and exact scope of isolation

The page owns one controller with at most two guest records. Each has its own
instance/generation IDs and one native top-level Worker; request UUIDs and the
actual worker-generated ID bind results. One command can be pending per guest.
Close removes that record, rejects its pending operation, discards its volatile
snapshot, and calls native Worker termination once. Late messages cannot create
a new record or overwrite another guest. This is cooperative trusted-code
ownership, not an adversarial same-origin or OS-process security boundary.

Loading/control deadlines request cancellation at 15,000 ms in the parent. A
stalled worker is terminated and failed; no ready/output result is fabricated.
Browser scheduling or OS suspension can delay the timer, so it is not a hard
CPU quota or an always-on background service. A pause preserves the actual
Worker; close does not. Native `pagehide` cleanup is provided, but must not be
called physically tested until there is evidence for that event path.

Upstream v86 may create a **nested Blob timer Worker per guest**. The CSP permits
`worker-src 'self' blob:` specifically for that unchanged upstream scheduling
code, while scripts/styles/connections stay local and no `unsafe-eval`, inline
scripts or external origins are permitted. `wasm-unsafe-eval` permits actual WASM
compilation/JIT. We do not hide or replace browser capability APIs to suppress
upstream Workers. Page-created guest Worker counts are not total browser thread
or process counts.

Upstream creates a virtual NIC internally, but this configuration provides no
network adapter/relay, external network URL, filesystem sharing, audio, keyboard,
mouse or screen adapter. The original guest uses only its bounded UART commands.
“No network relay configured” does not mean that the emulated NIC device is
absent. No Cloud Gaming server or backend is created.

## Run the isolated experiment

From repository root:

```sh
node web/experiments/x86-guest/server.mjs
```

Open the printed loopback URL. Start a guest explicitly, send `I`, `Z` or `Q`,
pause it, capture a snapshot, resume/change the counter, pause again and restore.
The local server serves only the explicit owned/vendor allowlist. Its fault
controls exist only in the Node test API, with no HTTP control endpoint.

Host checks require a fresh output directory whose parent already exists:

```sh
WUT_X86_HOST_EVIDENCE=/absolute/fresh/host-output \
  node web/experiments/x86-guest/test-host.mjs
```

Browser qualification uses the existing locked Playwright dependencies:

```sh
WUT_X86_EVIDENCE=/absolute/fresh/browser-output \
  node web/experiments/x86-guest/test-browser.mjs
```

`WUT_X86_ENGINES=chromium`, `firefox` or `webkit` selects a lane; absent selection
runs all three serially. Optional `WUT_TEST_*_EXECUTABLE` selects an installed
engine, with no security-disabling flags. Host response fixtures are pure input
contract checks, not invented execution evidence. On 13 December 2026, the local
host gate passed 44 assertions and the source-reviewed browser gate passed 207
assertions: 62 behavior assertions per Chromium, Firefox and Playwright Linux
WebKit lane, plus 21 shared source-hash checks. See [TEST_RESULTS.md](TEST_RESULTS.md)
and the preserved raw receipts in `evidence/`. This does not qualify physical
Safari, iPhone, iPad, deployed PWA, Android or external games.

The browser harness exercises two actual guests, different UART/RAM values,
native pause/resume/snapshot/restore, retained Documents/Workers across language
changes, one-guest close, reentrant loading/control close, a genuine snapshot
event held by an explicitly labeled test-only listener-delivery gate, actual
corrupt/held HTTP responses, and the real unchanged 15-second deadline. It never
changes guest outputs or claims its listener-delivery fixture is a natural OS
scheduling event. WPE's optional screenshot is omitted to avoid the previously
observed Playwright screenshot helper inline-style CSP side effect; functional
assertions and the unexpected-console gate remain.

The final harness does not enable Playwright request interception on WebKit.
An actual two-Worker diagnostic and the installed Playwright source established
that its protocol interception pauses **all** requests, including Blob URLs,
even when the JavaScript route pattern is limited to HTTP. This interferes with
upstream's immediate Blob URL revocation. Both failed browser attempts and the
two diagnostic receipts are retained. The product, upstream binaries, CSP and
browser security settings stayed unchanged. Native request/console observation
and all off-origin/non-GET failure assertions still run on every engine. The
unchanged strict local CSP remains the browser's resource policy; this harness
transport exception is not a claim of general network isolation.

## Licensing and primary references

`vendor/LICENSE` preserves v86's BSD-2-Clause text; `vendor/LICENSE.MIT` preserves
the floppy component's MIT notice. The original two SoftFloat notice blocks
remain unchanged. `SOFTFLOAT_ALL_NOTICES.txt` additionally preserves all **15**
distinct copyright/license blocks from the exact pinned SoftFloat amalgamation.
The embedded Zstandard version is **1.4.5**; `ZSTD_LICENSE.txt` preserves that
upstream BSD option verbatim and `ZSTD_NOTICES.txt` preserves all **11** distinct
embedded copyright blocks. Source Git blobs, SHA-256 and extraction details are
in `research/dependency-notice-review.json`. No test-only OS images or upstream
guest fixtures are included.

Primary source reads, 13 December 2026 (Asia/Bangkok):

- [Pinned public V86Options and APIs](https://github.com/copy/v86/blob/3d290f2fcdde31e41a70374fc87fc6ba19bc6849/v86.d.ts)
- [Pinned starter / API implementation](https://github.com/copy/v86/blob/3d290f2fcdde31e41a70374fc87fc6ba19bc6849/src/browser/starter.js)
- [Pinned IDE controller](https://github.com/copy/v86/blob/3d290f2fcdde31e41a70374fc87fc6ba19bc6849/src/ide.js)
- [Pinned PCI restore](https://github.com/copy/v86/blob/3d290f2fcdde31e41a70374fc87fc6ba19bc6849/src/pci.js)
- [Upstream architecture, compatibility and licensing](https://github.com/copy/v86/blob/3d290f2fcdde31e41a70374fc87fc6ba19bc6849/Readme.md)
- [Zstandard v1.4.5 BSD license](https://github.com/facebook/zstd/blob/v1.4.5/LICENSE)

Upstream's broader OS compatibility statements do not qualify this Wut program.
Physical Safari/iPhone/iPad, installed PWA, offline shell, large guests, real games,
graphics/audio, arbitrary code, long-term background operation and OS-crash
snapshot persistence are outside this prototype's current evidence.
