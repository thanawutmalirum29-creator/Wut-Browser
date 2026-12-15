# Frozen 8e4 short CI — verified selective retry

The original short CI now passes on the same reviewed source. Run
[49426996803, attempt 2](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49426996803/attempts/2)
and its aggregate job **152158271627** completed successfully. PR #31 still had
head `8e4a54b947ee63d32b8259fc19135c77eb197c6e`, tested merge
`a1db52f94668656eac8ab89f61745c38ac028282`, and tree
`d6bcaded77a253b497ef6c8922e10b3913d3cb4d` at the final primary API observation.
No product, test, timeout, concurrency, sandbox or gate edits were made for the retry.

## Execution and producer identity

Root invoked exactly one selective retry after every first-attempt job was
terminal and all **24 original archives** were retained and SHA-256 verified.
The first attempt remains a real **149/150 failure** at Chromium startup; its
original decoded log and lossless gzip remain in the preceding qualification
checkpoint. The successful retry does not replace that failure record.

Only **Cloud-play** and **verify-complete-evidence** actually executed in attempt
2. GitHub displayed new IDs for **20 previously successful jobs**, but their
runner, start/completion times and steps matched their original execution.
QA ran the unchanged `Evidence.for_job` / `check_carried` logic against the
complete retained primary API responses. Every existing source, native, build,
Desktop, Host and smoke artifact still resolves to its **actual producer attempt
1**. Neither copied job rows nor artifact filenames were relabeled as new tests.

The original aggregate ZIP is artifact **16828172882**, 4,286 bytes, SHA-256
`53b2173a75b2c29d5d9c708ddd0eb8ef8e6ffe0df1c79b5e1e17fee75b99729c`.
Its `verified.json` is preserved byte for byte. All **18 aggregate input
artifact IDs and digests** match the independently verified first-attempt
originals. The three component proof hashes recompute with the unchanged
`impact.identity` function and the original `source-1` receipt.

## Independent evidence closure

| Evidence | Verified result |
| --- | --- |
| Fresh full Cloud retry | 150/150; zero failed, skipped or cancelled; separate Agent 2 original-log review |
| Full API 37 canonical | 68 complete: 60 passed, 8 explicitly permitted phase skips |
| Eight native shadows | Exact inventory/outcomes, provider, device fingerprint and APK binding match canonical |
| Full selected API 35 regression | 42 complete: 40 passed, 2 unchanged allowed unsupported-operation skips; corrected localization and retirement cases passed |
| Actual build archive | All 8 APKs and 5 metadata files match the immutable bundle manifest |
| Original JVM reports | 119/119: App 53, Core 66; exact source method inventory, zero skips |
| Cloud smoke | All five original 1/2/4/6/8 stream reports passed unchanged strict validators |
| Host | 28 tests, 10 TURN frames, Direct and Caddy loopback passed |
| Desktop / Web / Runtime | Existing same-source independent results remain preserved in the preceding checkpoint |

QA independently verified all 1,262 canonical and 663 API 35 extracted members
against their original ZIPs; all eight shadow archives covered another 1,222
verified members. The actual Android input bundle and build-report ZIP were
downloaded once and verified, closing the distinction between recorded hashes
and retained original APK bytes.

The aggregate's canonical, API 35, shadow, Host, smoke and measured-duration
objects exactly match these independently validated results. Its successful
original CI execution reports all **18 negative controls** rejected. Their names
match the unchanged source contract; QA did not rerun those controls or the
already verified native tests merely to duplicate their evidence.

## Scope and next gate

This is successful **short CI** on the frozen product and tests. The planner
channel remains `smoke`, with no intermediate 30- or 60-minute job. The aggregate
records no cross-run component reuse; selective retry still carries the actual
first-attempt executions described above.

Final preview/stable endurance, publication-source checks and release gates
remain separate. Stable v0.2.0 and the production Web pin remain unchanged.
Future documentation-only qualification may use the existing producer rules,
but must not rewrite artifact ownership or treat this short run as long-duration
evidence. The next source change must be evaluated by the unchanged planner.

The scripts here are the exact local evidence-review scripts, with their recorded
workspace paths. All primary snapshots, aggregate originals and review receipts
are listed in `SHA256SUMS`; complete large producer ZIPs remain at the paths in
`attempt1-terminal-retry-guard.json` and in their original GitHub Actions run.
