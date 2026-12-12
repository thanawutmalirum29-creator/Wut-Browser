# Actual owned Chromium process crash recovery — proposed gate

Status: **historical local Chromium 151 qualification passed 78 assertions; two isolated CI attempts failed before any browser launch. The new positive native sandbox gate's first local attempt failed before CDP; an actual Ubuntu CI qualification is pending.** All original results are preserved. This is an isolated QA branch, not a product or dependency change. A passing graceful browser close is not used as crash evidence.

## Actual local result

The qualified attempt ran on 13 December 2026 at **05:36:11.066–05:36:14.348 Bangkok**. It observed one actual, identity-checked browser `SIGKILL`, then a different native browser process using the same disposable profile. All two Library definitions/profile notes, installed Hello package bytes, native VFS tables and the 256-byte OPFS file matched the acknowledged pre-crash values. The OPFS worker used a real sync access handle. Four Library write transactions and three VFS write transactions completed with trusted native events before the signal.

Cold-restored rows were inactive and started no Hello Worker. One explicit Run created one new native Worker, produced trusted `prepared`, `started` and completed `result` messages, and terminated exactly once. The other saved definition remained inactive. Both native browser processes exited, the disposable profile was removed, and all 54 original and served product files retained their exact hashes. There were no page errors, off-origin product requests or console errors; one native same-origin sandbox warning per page context remains in the raw report.

The qualified native UI trace records an actual selected-game transition: immediately after the click, `fieldset.disabled` was true and no file row had rendered; at the existing readiness boundary it was false and the expected file appeared. This newly observed trace supports the corrected predicate. It does not invent an unrecorded fieldset value for the first attempt.

Evidence is in [the source-bound proof](evidence/runtime-crash-recovery/proof.json), [the qualified raw report](evidence/runtime-crash-recovery/qualified/report.json), [the failed first report](evidence/runtime-crash-recovery/history/first/report.json), and [the complete payload manifest](evidence/runtime-crash-recovery/manifest.json). Those local reports record exact native process ownership and arguments without security-disabling flags, but do not contain a positive native sandbox status observation. They are not retrospectively qualified by the new sandbox gate. Local success does not stand in for CI or a release gate on a different source.

## Actual CI preflight failures and the proposed native sandbox gate

[Run 49037596020](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49037596020) at source `578bd418c26cba045c3f1c47e2d39f2c0434a57f` failed in the native installation preflight. [Diagnostic run 49037939115](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49037939115) at source `86d437df8c89f9ab44a0eb4d9da462bb7bbb96b4` preserved the same guards and recorded the specific failure: `sandbox-setuid-bit`. Both `/opt/google/chrome/chrome` and `/opt/google/chrome/chrome-sandbox` existed, were executable, and reported UID 0 and mode 777; the helper had no SUID bit. Neither run launched a browser, built the product, or performed a crash test. Their original artifacts remain failed evidence.

Chromium's [Linux sandbox documentation](https://chromium.googlesource.com/chromium/src/+/main/docs/linux/sandboxing.md) and [zygote host implementation](https://chromium.googlesource.com/chromium/src/+/main/content/browser/zygote_host/zygote_host_impl_linux.cc) describe user namespaces as a supported alternative to the SUID helper. Missing that file bit alone does not determine whether the native browser can use its namespace sandbox. The candidate retains executable/root ownership diagnostics, requires a non-root test user, and reads Chrome's own `chrome://sandbox/` page in **each of the two exact disposable native child processes**, before returning its context to the product harness.

The candidate requires exactly one positive row for `Layer 1 Sandbox: Namespace`, PID namespaces, network namespaces, and Seccomp-BPF, plus Chrome's adequate-sandbox evaluation. It records all observed table rows and native process identity before and after the internal-page observation. The [native status provider](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/ui/webui/sandbox/sandbox_internals_ui.cc) and [UI implementation](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/resources/sandbox_internals/sandbox_internals.ts) define these fields. This is Chrome's renderer sandbox report, not a per-thread kernel audit or a statement about the surrounding host container. A missing page, unsupported report, negative field, wrong process identity, or launch failure stops before product interaction and before `SIGKILL`. There is no success fallback and no security setting, file mode, kernel configuration, or launch-argument change.

On 13 December 2026 at **06:13:21 Bangkok**, the first source-reviewed local attempt used full native Chrome with the unchanged arguments and exact 54-file f1 input. The browser exited with `SIGABRT` before its CDP endpoint: `process_singleton_posix.cc:297` reported `socket() failed: Operation not permitted (1)`. The original result is **FAILED, 6 assertions**, with no native sandbox observation, product HTTP request or test signal. The owned child had exited and its disposable profile was removed. This local socket restriction prevents qualification in that environment; it does not establish a native namespace-sandbox or product failure.

The reviewed next step is one separate Ubuntu CI attempt using the same helper and native arguments, with the positive sandbox gate still mandatory in both child processes. No local retry or security workaround was performed. [The immutable history and approval manifest](evidence/runtime-crash-recovery/native-sandbox/manifest.json) binds both original failed CI bundles, the failed local bundle, source reviews and this revised execution sequence. The pending CI result must stand on its own evidence; these failures are not converted into passes.

## First actual attempt and observation correction

On 13 December 2026 at 05:33 Bangkok, the native Chromium attempt with no security-disabling launch flags made the reviewed forced exit and reopened the same profile. Exact Library rows/notes and installed package bytes were observed after the restart. The original report remains **FAILED, 62 assertions** (`d3bb03c626b6b27b064f1554b557b500b8e1ff62d40d1ca8afa654134c82943c`): its VFS UI row-count assertion saw zero rather than one. It stopped before the native post-crash VFS/OPFS readback, so that report proves neither post-crash OPFS loss nor post-crash OPFS preservation.

Source review found that the UI exposes selection loading through the native `HTMLFieldSetElement.disabled` property. The original predicate called Playwright `isDisabled()` on the fieldset itself; the installed Playwright implementation treats native disabled form controls as button/input/select/textarea/option/optgroup, rather than the fieldset element. The corrected test reads the native property atomically with the product's ready/busy state and requires the exact selected game ID and title. This is a source-supported readiness defect; the original failed run did not record the fieldset property, so its exact live state is not retrospectively invented.

The corrected attempt retained before-click, after-click and ready UI observations and wrote actual post-crash VFS/OPFS readbacks before the unchanged row-count assertion. The harness also preserves failure-only snapshots and a screenshot if a later attempt fails. No product code, expected stored data, signal safeguard, security setting, timeout for a product operation or flush delay changed.

## ขอบเขตและสิ่งที่ตรวจ

ใช้ Chromium บน Linux กับโปรไฟล์ทดลองใหม่ที่ชุดทดสอบเป็นผู้สร้าง และเว็บไซต์ Wut บน loopback เท่านั้น สร้างรายการ Hello สองรายการพร้อมโน้ตแยกกันผ่าน UI ของ Lab และเก็บไฟล์ไบนารีที่เป็นของชุดทดสอบหนึ่งไฟล์ผ่าน FileChooser ของคลังไฟล์ จากนั้นอ่านข้อมูลจริงกลับเพื่อตรวจทุก byte ก่อนหยุด browser process กะทันหันหนึ่งครั้ง

ข้อมูลที่ถือว่าบันทึกสำเร็จต้องมีหลักฐานครบดังนี้:

1. UI ของ Library ทำงานเสร็จและ IndexedDB ส่งเหตุการณ์ `complete` จริงสำหรับการสร้างรายการและบันทึกโน้ตทั้งหมด ตัวตรวจรับฟัง native event โดยไม่เปลี่ยนผลหรือเวลาที่ธุรกรรมเสร็จ
2. VFS แสดงผล `stored`, metadata ถูกอ่านกลับผ่าน native readonly IndexedDB transaction และไม่มี blob อยู่ในสถานะ staged
3. Worker ของ VFS ตอบกลับ native message ที่เชื่อถือได้ว่าการเขียนเสร็จ พร้อมขนาด แฮช และวิธี OPFS ที่ใช้จริง ชุดทดสอบอ่าน native OPFS file โดยตรงอีกครั้งและเปรียบเทียบทุก byte กับต้นฉบับ
4. บันทึก receipt ลงโฟลเดอร์ผลทดสอบใหม่ด้วย `wx` ก่อนอนุญาตขั้นตอนส่งสัญญาณ ไม่มีการเพิ่มเวลารอเพื่อเดาว่า flush สำเร็จ

หลังเปิด browser process ใหม่ด้วยโปรไฟล์เดิมและ origin เดิม ต้องพบ ID, revision, label, note, package bytes, VFS generations/blob IDs และ file bytes ตรงกับข้อมูลที่ยืนยันแล้ว รายการ runtime ต้องยังไม่ทำงานและไม่มี Hello Worker เริ่มเอง ผู้ใช้จำลองกด Run หนึ่งรายการจึงจะเกิด Worker ใหม่และผล Hello จริง รายการอีกตัวคง inactive ส่วนข้อความที่พิมพ์แต่ยังไม่กดบันทึกไม่ถือเป็นข้อมูลที่กู้คืน

## Exact process ownership and safety contract

`runtime-crash-process.mjs` starts the native executable directly with Node `spawn`, without a shell. Its only signal target is that returned `ChildProcess`. Before each signal it verifies all of the following from that exact `/proc/<pid>`:

- PID is the newly created child, with PPID equal to this harness's Node PID and UID equal to this test user.
- Native executable is exactly the resolved launch executable. Every native argument matches the launch arguments, including the one unique `--user-data-dir` path.
- The disposable profile directory belongs to this user and its unique owner marker is unchanged.
- Native process start ticks match the first observation, and the child has not exited. This rejects reuse of a PID.

The browser exposes an ephemeral CDP endpoint on `127.0.0.1` only. The harness connects only to the endpoint emitted by its own child; it never probes an existing browser or account session. There is no PID scan, process-group signal, `pkill`, or signal to Cloud Browser, another agent's browser, or the operating system.

After the pre-crash receipts and ownership checks, the one intended forced signal is `SIGKILL`. The test requires the native child exit to report `signal: SIGKILL`, a null exit code, and actual CDP disconnection. It does not call page/context/browser close before that signal. After recovery, normal cleanup uses CDP `Browser.close`; both its CDP command and the final Playwright disconnection have explicit five-second deadlines. A stuck owned cleanup may use identity-checked `SIGTERM`, recorded separately and never counted as the crash step. These deadlines bound cleanup only; they are not storage-flush waits. A live process whose identity cannot be proved is not signalled or followed with broad cleanup.

The harness does not accept extra arbitrary browser flags. It never adds `--no-sandbox`, sandbox-disabling switches, `--disable-web-security`, certificate overrides, or site isolation bypasses; the product's actual security headers remain unchanged. If an environment cannot launch native Chrome and provide the required positive namespace sandbox report, the gate fails rather than changing the security model. CI uses the runner's existing root-owned Chrome installation as a non-root test user and does not require or add a SUID bit. Neither the test nor the workflow modifies permissions, kernel settings or system security policy.

## Frozen product and output contract

The gate targets the exact qualified Web 0.2.1 distribution:

| Property | Required value |
| --- | --- |
| Shell | `f1a18ac265fb3e88b4ef7626` |
| Distribution files | 54 |
| Sorted path/byte-count/SHA-256 inventory digest | `0d99b144a98d332aa0f7e1b17db11f3ef0d43906318c918488be5ce6d05c0d99` |
| Product source | functional main `f99739f58ff2beb8272486852b834b27b738c433` |
| Branch base | local `5741d48bb3b133c34c5bf0db8e99bd5105aae224`, equivalent to published documentation checkpoint `31b0b62af9bb00d2a769b0e152a80a24c36ff1cb`; product bytes unchanged |

The source distribution is copied byte for byte into a fresh evidence directory before launch. Exact source and copied distribution inventories are checked again after the attempt. The loopback server uses the copied product `_headers`. All observed off-origin product requests fail the gate. Warnings are retained verbatim; this gate does not confuse native same-origin sandbox advisories with console errors or claim a zero-warning log.

Output directories must not already exist. A failed attempt keeps its original report, native browser logs, pre-crash receipts and partial observations. Disposable browser profiles remain under the system temporary directory, outside the uploaded evidence; they are removed only after the owned processes have exited. No account credentials or game sessions are involved.

## Reviewed execution command

Run only after the source/protocol have been reviewed and the browser window has been coordinated with other agents. Supply the actual f1 distribution and an unused evidence directory:

```bash
WUT_CRASH_RECOVERY_REVIEWED=1 \
WUT_CRASH_RECOVERY_DIST=/absolute/path/to/verified/f1/dist \
WUT_CRASH_RECOVERY_EVIDENCE=/absolute/path/to/new/crash-evidence \
WUT_TEST_CHROMIUM_EXECUTABLE=/absolute/path/to/native/chrome \
node web/tests/runtime-crash-recovery.mjs
```

The isolated `web-runtime-crash-recovery.yml` workflow builds the unchanged product from its branch and checks the same pinned inventory before launch. It uses only read permissions, preserves failure artifacts, does not cancel other runs, and has no deployment step. It does not change Android CI, Web release CI or duration gates.

## Limits of any eventual result

This proves only the observed persistence of **already acknowledged** owned data across this actual browser process crash. Native IndexedDB `complete`, strict VFS transactions and OPFS method acknowledgements do not establish a universal guarantee against physical power loss, storage-device failure, OS reboot, storage eviction or a crash during an uncommitted write. The Library uses its existing native default transaction durability; the VFS explicitly requests strict durability. Their actual observed durability values are recorded.

This does not restore JavaScript heaps, running game state, sockets, external website login, or unsaved drafts. It does not test iOS/iPadOS, physical Safari, Wolvesville, Roblox, device memory pressure, or game performance. OPFS is required for this particular gate; an IndexedDB fallback is reported as a failed precondition rather than claimed as OPFS coverage. The existing actual process-reopen, offline, migration, isolation and duration reports retain their separate scopes.
