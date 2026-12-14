# Transport matrix: original 45-case observation

Original source: `2e888eaf790e4cf5f1718e22f1abe3fd8860897d`, tree `d9d25950564475bcdb63c423f9cbf66e0001294e`. The candidate PR remains separately frozen at `bc3960a2084a55c8ece19bce98538d1b87dd790c`; this evidence branch does not change its product or CI inputs.

## Observed result

The process ran from 2026-12-14 20:46:04.881 UTC to 21:08:23.606 UTC (15 December 03:46–04:08 Asia/Bangkok). It exited **1** with `completed-with-fixture-failures`: **42 measured cases and 3 setup failures**, across nine rates, five pane populations and one 30-second measurement per case. “Measured” describes a completed observation and is not a performance, usability or release pass.

P is the number of panes with at least one newly decoded and painted image inside the fixed window. A is the number with both complete down/up acknowledgment bodies received inside that same window. The denominator is the requested pane count. Receiving a key acknowledgment does not establish that the screen updated.

| Shared TCP payload kbps | 1 pane | 2 panes | 4 panes | 6 panes | 8 panes |
| ---: | --- | --- | --- | --- | --- |
| 4 | P 1/1; A 1/1 | P 1/2; A 2/2 | P 0/4; A 4/4 | P 0/6; A 0/6 | P 0/8; A 0/8 |
| 8 | P 1/1; A 1/1 | Setup failed | P 2/4; A 4/4 | P 1/6; A 6/6 | P 0/8; A 8/8 |
| 16 | P 1/1; A 1/1 | P 2/2; A 2/2 | P 4/4; A 4/4 | P 6/6; A 6/6 | P 8/8; A 8/8 |
| 32 | P 1/1; A 1/1 | P 2/2; A 2/2 | P 4/4; A 4/4 | Setup failed | P 8/8; A 8/8 |
| 64 | P 1/1; A 1/1 | P 2/2; A 2/2 | P 4/4; A 4/4 | P 6/6; A 6/6 | P 8/8; A 8/8 |
| 128 | P 1/1; A 1/1 | P 2/2; A 2/2 | P 4/4; A 4/4 | P 6/6; A 6/6 | P 8/8; A 8/8 |
| 256 | P 1/1; A 1/1 | P 2/2; A 2/2 | P 4/4; A 4/4 | P 6/6; A 6/6 | P 8/8; A 8/8 |
| 512 | P 1/1; A 1/1 | P 2/2; A 2/2 | Setup failed | P 6/6; A 6/6 | P 8/8; A 8/8 |
| 1000 | P 1/1; A 1/1 | P 2/2; A 2/2 | P 4/4; A 4/4 | P 6/6; A 6/6 | P 8/8; A 8/8 |

The setup failures were 8 kbps/2 panes, 32 kbps/6 panes and 512 kbps/4 panes. They occurred at the unpaced warmup baseline assertion, before measurement. Their exact failed conjunct was not serialized by the frozen driver, so those cells have **no rate-performance result**. Later diagnostic runs remain separate and cannot replace these original observations.

Across the 42 measured cases, 143/177 panes painted a new image; 173/177 received at least one complete acknowledgment and 163/177 received both. There were 729 painted updates and 336 in-window complete acknowledgment bodies. One further acknowledgment arrived during drain. Seven in-window browser request failures remain in the original results. Ten server read-abort events were recorded during teardown; asynchronous callbacks can occur after the abort snapshot, so snapshot time is not substituted for phase ownership.

At 4 kbps, the 4/6/8-pane cases painted no new image during 30 seconds. At 8 kbps/8 panes, no new image was painted although all 16 acknowledgments arrived. At higher rates the fixture generally produced six updates because its scene changes once every five seconds and unchanged images are suppressed. This is **not a maximum-FPS measurement**.

Six fake-Host panes lacked an applied key-up at final teardown (one at 4 kbps/6 panes and five at 4 kbps/8 panes). This is a fixture delivery observation, not a proof of production Host key-release behavior. The supplementary pair receipt separates server application, browser acknowledgment, fixed window, drain and final teardown.

## Exact scope and limitations

The unmodified shipped receiver runs in same-origin child iframes with its real parent scheduler. A native userspace TCP proxy shares one bidirectional payload budget across all connections. The owned local fake Host supplies preencoded deterministic JPEG boards at a 720 maximum setting with Auto Fit and RTC disabled. Chromium 151.0.7922.34 runs with its sandbox enabled. Requests outside the owned origin are blocked; allowed requests are forwarded unchanged.

The rate accounts for HTTP bytes carried in TCP payload, and excludes IP/TCP headers, TCP ACK packets, TLS, packet loss and retransmissions. This is not a carrier/WAN/public relay measurement, production Host capture or CPU/power benchmark, real-game test, or physical mobile-device proof. Node harness CPU is not game/Host CPU. Unpaced warmup, measurement, drain and abort remain separate. Each cell has one trial, with no statistical repeatability claim.

Other local Gradle builds and tests overlapped the run. `receiver-matrix-environment.json` binds the seven known original receipts/logs and distinguishes actual intervals from receipt-creation timestamps. Two receipts reference one identical 35-second log; it is not counted as two independent builds. This observed concurrency does not prove the cause of any warmup failure and is not a complete host-contention trace. The later execution-context receipt supplements the earlier embedded snapshot without rewriting that snapshot.

## Files and verification

- `original-matrix.zip`: all 45 unchanged case JSON files, the original aggregate report and process output log (47 members). No rerun overwrites an original cell.
- `reviews-and-execution-context.zip`: author analysis, independent review, root delivery audit, exact scripts, original and corrected reviewer analyses, and the referenced concurrent-work receipts/logs. Earlier analysis mistakes are retained and labeled; they do not alter native observations.
- `archive-manifest.json`: SHA-256 and size of both ZIPs and every member, plus the readable copies. ZIP CRC, duplicate member names and every archived byte were checked against the originals before commit.
- Readable CSV/Markdown and JSON copies expose the per-pane delivery, acknowledgment, loss and setup status. Absolute scratch paths in original receipts document provenance and are historical; the archived relative paths carry the durable contents.

To recheck, verify ZIP SHA-256 and each member against `archive-manifest.json`, then extract into a new empty directory. Original observer, pacer and receiver source remain in this branch's parent commit. Analysis scripts use their recorded paths and may need explicit path relocation; that must not modify their numerical or acceptance predicates.

## Follow-up

A separate diagnostic-only branch records raw warmup baseline rows before the unchanged assertion. One new 8 kbps/2-pane observation reproduced a failed document association before pacing started. That new evidence narrows its own occurrence; it does not establish the exact conjunct for any of the three earlier failures. Fixing the harness requires identifying the document lifecycle and independent review while preserving the original receiver acceptance checks, deadlines and this complete matrix.

## Current candidate checkpoint

`qualification-bc3960a-receipts.zip` binds the latest source and read-only GitHub snapshot to PR #31 head `bc3960a2084a55c8ece19bce98538d1b87dd790c`, actual merge `5d59d7d09358bd045e29fcc65f8afcc21edab477`, tree `cabb257a0b6f954508b7eedae4782f38c24413ca`. Root independently checked original build/input ZIPs and all 73 members: 116 JVM tests (53 App, 63 Core), zero failure/error/skip, lint zero errors, 87 warnings and 2 hints, five input variants/eight APKs, fixture and disposable debug-signer checks, and 128 packaged-asset comparisons.

Web eight groups, Runtime four groups, Desktop Linux/Windows and Host are actual unchanged-planner PR reuse decisions from the pinned successful original components, not new executions. Root independently reran the unchanged component validators. Cloud Play 112/112 and five 1/2/4/6/8-stream smokes are fresh new-source results; original Android device/upgrade and Cloud 30/60-minute reports were pending at this snapshot. Main stays `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`. Neither this checkpoint nor elapsed time qualifies a merge or release. The archive contains receipts, not the large original APK/installer ZIPs; those retain their exact Actions artifact IDs/digests and must be retrieved or rematerialized before repeating a validator.
