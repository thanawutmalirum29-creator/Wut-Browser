# Fresh Web and Runtime evidence — candidate 8e4a54b

## Bound source and outcome

Candidate `8e4a54b947ee63d32b8259fc19135c77eb197c6e` was tested as PR 31 merge `a1db52f94668656eac8ab89f61745c38ac028282`, tree `d6bcaded77a253b497ef6c8922e10b3913d3cb4d`, on base `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`. The retained PR response and Git merge parents were independently checked. This checkpoint changes only documentation and evidence.

- Web run **49426996777**, attempt 1: all **8 required jobs passed**. The unchanged candidate Web gate accepted all **9 original artifacts**, including exact producers, current source, runner identity, locked dependencies, generated build markers and Update Center evidence.
- Runtime prototype run **49426996765**, attempt 1: all **4 required jobs passed**. The unchanged gate accepted all **5 original artifacts**. The independent report audit additionally verified **17 passing reports**, **2,106 producer-declared assertions**, **20 harness hash checks**, **184 explicit report-source hash checks**, and **6 screenshot hashes**.
- Both workflows ran fresh. Their original planner receipts contain `reused: {}`. The actual candidate also changes `ROADMAP.md`, which the unchanged planner classifies as universal; the earlier conditional two-test-only reuse discussion does not apply unchanged to this publication.

There are **14 exact original ZIPs**, totaling **39,528,809 bytes**, under `archives/`. Their downloaded bytes match the live GitHub SHA-256 digests and sizes in the retained terminal artifact responses. `original-archives-manifest.json` records each identity, producer run, size, SHA-256 and Git blob SHA.

## Web report and build audit

`web-independent-review.json` records **50 passing primary producer reports** and **6,821 declared assertions** where producers emit numerical counts. Three duplicate published-baseline identity receipts are listed separately. Every declared top-level engine result in those reports passed. These numbers describe the retained reports; they are not gameplay or endurance measurements.

All three real desktop engines completed the exact **eight Update Center scenarios**. Each producer preserved the expected source hashes before and after testing, the exact distribution snapshot, generated worker pins and the retained Stable package. The unchanged validator checked those assets against the producer build checks. The static distribution's **63 shell assets** also independently matched their integrity declarations and the same build used by all three Update Center reports.

The fixtures cover desktop Chromium, Firefox and Linux WebKit, owned Local Runtime/Worker/WASM behavior, browser storage and offline/manual-update flows, retained profiles, and real Cloud Play host sessions. They do not establish physical installed Safari/iOS, commercial game compatibility, arbitrary WASI support, a production deployment or final continuous-duration qualification. Individual report scope limits remain authoritative.

## Static setup observation

The previous static-Web cancellation remains preserved in the separate 434 evidence. On this fresh source, the original signed APT dependency fetch completed **68.9 MB in 5 seconds (12.9 MB/s)**; the full browser installation step took **32 seconds**, and the complete static test step took **178 seconds**. No mirror, dependency-install command, signature check, test scope or 20-minute job limit was changed. The prior download stall did not recur. The complete original static-job log is preserved losslessly as gzip, with its decoded SHA-256 recorded in the Web review.

## Separate Cloud blocker remains explicit

The main Android/Desktop/Cloud workflow 49426996803 is a separate qualification surface. Its original cloud-play job 152142134708 reported **149/150 passed, one failed, zero skipped/cancelled**. The failed direct Snapshot lease case timed out in its first UI-browser launch before any server, page or lease assertion existed. The authenticated Agent lease case and the corrected peer-recovery case actually passed.

`cloud-startup-precondition-review.json` binds the exact original log digest and failing call, distinguishes the existing production startup helper from this fixture's direct launch, and verifies that the entire Cloud source tree is byte-identical to the earlier scoped 150/150 run. DBus/fontconfig messages do not establish the cause of the launch timeout. This review neither changes source/deadlines/sandbox/concurrency nor converts the original failure into a pass. Original log retention and any subsequent attempt provenance are owned by the main QA checkpoint.

Web and Runtime success does not replace Android, Desktop, Cloud, release or final endurance requirements. Stable releases remain unchanged. The user postponed intermediate 30/60-minute endurance runs until final source qualification; the final acceptance requirements are unchanged.

## Reproduce evidence validation without rerunning product tests

`verify-cached-web-evidence.py` imports the tested candidate's unchanged `scripts/merge_evidence.py`. It substitutes only retained original GitHub API responses and exact original ZIP transport. Compared with the previous adapter, only the three frozen candidate identity constants changed. It does not replace predicates, edit artifacts or rerun browsers.

Use a clean detached checkout at `a1db52f94668656eac8ab89f61745c38ac028282`, pass that directory as `--repo`, this evidence directory as `--evidence`, and a new output directory as `--output`; select `web` or `runtime`. Existing validation outputs and source decisions are retained under `web-gate/` and `runtime-gate/`.
