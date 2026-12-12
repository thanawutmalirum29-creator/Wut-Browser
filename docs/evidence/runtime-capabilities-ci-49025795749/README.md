# Runtime capability prototype — verified CI evidence

Checkpoint: **13 December 2026, Asia/Bangkok**. [CI 49025795749](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49025795749) completed **4/4 jobs successfully** at 04:03:07, attempt 1. This is evidence for the isolated experimental branch; it does not qualify the deployed Web 0.2.0 product or the later Web 0.2.1 integration candidate.

- Source: [`0f274d2c5eb3258be5dd7194c2092717e9a2e2d5`](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/0f274d2c5eb3258be5dd7194c2092717e9a2e2d5), branch `feature/web-runtime-capabilities-prototype`.
- Full tree: `488e29f5e217ade40b7959e09ef382b9e53e617d`, identical to reviewed local `12704d0e0d554f89d98626b1575a8ca16074ff33`.
- Actual downloads: **four original CI ZIPs**, **63 original entries**, **18 browser suite reports** and **three host suites**. SHA-256, sizes, archive CRCs and source hashes were checked against GitHub metadata.
- Combined reported assertions: **2,670**, comprising **2,533 browser** and **137 host** assertions. The browser count includes **222 repeated per-shard source hash checks**; these are not 2,670 unique functional scenarios or a performance score.

## Actual capability observations

| CI engine | Capability assertions | Owned SIMD execution | Isolated SAB/Atomics | WebGPU outcome | Actual requested 15 s deadline, browser clock |
| --- | --- | --- | --- | --- | --- |
| Chromium 151.0.7922.34 | 188 | Verified | Verified | `null-adapter`; no compute proof | 15,012.6 ms |
| Firefox 153.0 | 187 | Verified | Verified | API unavailable; no compute proof | 15,459 ms |
| Linux Playwright WebKit 26.5 | 187 | Verified | Verified | API unavailable; no compute proof | 15,021 ms |

Each capability shard includes 13 source hash checks. The CI capability total is **562**; the earlier local total **536** counts the same 13 common checks only once. The other five browser suites also passed in every engine: restricted WASI 48, packages 93, concurrent writers 80, coordinator 210 and saved library 226 assertions per engine. Host counts are 56, 55 and 26.

The owned 69-byte SIMD program executed actual SIMD instructions. The isolated page exchanged a real 16-byte SharedArrayBuffer and verified its Atomics challenge; the ordinary nonisolated page reported unavailable and did not start a shared-memory Worker. Each engine observed 15 actual native Workers, each terminated once. Held-response deadlines used real time; cancellation, late results, malformed messages and corrupt/oversize WASM were checked. All three capability runs had zero page errors, console errors and off-origin requests.

**No positive GPU execution or physical GPU claim is supported by these runs.** A missing adapter is recorded as such. Native `visibilitychange`/`pagehide` cancellation paths remain **Not Tested**, and a requested foreground timer is not a hard operating-system deadline. This evidence does not establish physical Safari/iPhone/iPad, installed PWA, OS restart or memory-pressure behavior, external-game authentication/gameplay, arbitrary APK/EXE execution, full WASI support, third-party cookie isolation, RAM/FPS or background survival.

## Preserved history

The first local 497-assertion report contained four WebKit CSP console errors and is not accepted as a clean qualification. A separate native diagnostic showed that the public screenshot operation inserted inline styles despite its supplied options. The final harness omitted only the optional WebKit PNG, checked actual computed CSS and required an empty console in all engines. It did not relax CSP, patch dependencies or discard functional assertions. The historical report, diagnostic and screenshots remain on the experimental source branch, and the [local source/receipt review](local-source-peer-review.json) preserves their hashes. Fresh CI reports above are a separate run.

## Durable files and manifest scopes

The [durable evidence ZIP](wut-capabilities-ci-49025795749-evidence.zip) is **7,984,211 bytes**, SHA-256:

```text
9053a93489ecb90f3990362c13e2eb8ae9085ae5c1cd9b90ec78574a2a9b390b
```

Its 81 entries contain **80 explicitly listed payload files plus its original manifest**. [MANIFEST.json](MANIFEST.json) is the unchanged copy of that original manifest: it describes the full archive payload, not the smaller set of loose files in this repository directory. The loose [compact-manifest.json](compact-manifest.json) separately indexes this checkpoint's files, excluding itself. The archive retains the original four CI ZIPs, raw reports, source metadata and read-only verifier scripts; it contains no browser profiles or credentials.

[independent-ci-verification.json](independent-ci-verification.json) records the detailed gate. [handoff.json](handoff.json) records the counts, witnesses and limitations. [source-publication-verification.json](source-publication-verification.json) binds all 28 published paths and the exact source tree. [ROOT_REVIEW.json](ROOT_REVIEW.json) is the later complete independent review: it additionally checked all host results, all 80 payload files and all 81 archive entries. Its SHA-256 is `2c40f572f1761e8a8a0d2369729fb0fff08e6970c2a4462326644750bcbb88f8`; it is a companion receipt and does not alter the frozen archive.

ไทย: ต้นแบบนี้ผ่าน CI จริงครบ 4 งาน ตรวจ ZIP ต้นฉบับและ source ตรงกันแล้ว SIMD กับ SharedArrayBuffer ทดสอบการทำงานจริงในสาม engine แต่ยังไม่มีผล GPU compute ที่ผ่านในสภาพแวดล้อมนี้ งานรวม Web 0.2.1 และ CI ต่อเนื่อง 120 นาทีมีเกณฑ์แยกกัน ห้ามใช้ checkpoint นี้แทนผลของงานเหล่านั้นหรือผลบนอุปกรณ์ iPhone/iPad จริง
