# Frozen 8e4 candidate — independent component evidence

This checkpoint records original evidence for PR #31 head
`8e4a54b947ee63d32b8259fc19135c77eb197c6e`, tested merge
`a1db52f94668656eac8ab89f61745c38ac028282`, tree
`d6bcaded77a253b497ef6c8922e10b3913d3cb4d`. The main run is
[49426996803](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49426996803),
producer attempt **1**. This is a component checkpoint, not completed CI or release qualification.

## Verified originals

| Component | Independent result | Original evidence |
| --- | --- | --- |
| Cloud smoke 1/2/4/6/8 streams | All five unchanged raw-report validators passed; every source input matched | Five original ZIPs and source ZIPs in `archives/`; precise run/job/artifact IDs in receipts |
| Linux Desktop | 72 tests, native app/network/vault recovery, both installer launches and package hashes passed | Artifact 16825783647; unchanged `desktop_evidence.report` |
| Windows Desktop | 72 tests, native app/network/vault recovery, both installer launches and package hashes passed | Artifact 16827227575; unchanged `desktop_evidence.report` |
| Cloud Host | 28 tests, 10 TURN frames, Direct and Caddy loopback passed | Original artifact 16826833569, retained in `archives/` |
| Docker export | Original ZIP digest, inner payload hash, source/tree/image and restart log matched | Artifact 16827262919; payload streamed without loading or starting the image |
| Web | Unchanged evidence gate passed all 8 required jobs, 9 original ZIPs | Run 49426996777; independent receipt retained here |
| Runtime prototypes | Unchanged evidence gate passed all 4 required jobs, 5 original ZIPs | Run 49426996765; independent receipt retained here |

Desktop validators read actual installer files from one temporary platform
extraction at a time; these duplicate extractions were removed after validation.
Large original ZIPs remain at `evidence/qa/cloud8e4/original-<artifact-id>.zip`
in the shared workspace and in the source Actions run. Their full sizes and
SHA-256 digests are retained. `original-members/` contains exact small original
reports, logs and the Linux static archive, with member provenance; these copies
are not presented as original GitHub ZIP archives.

The Web/Runtime author checkpoint retains all 14 originals. QA independently
refreshed the six run/jobs/artifact API responses and confirmed exact agreement,
then replayed the unchanged gate with original ZIP transport. No local browser
or product tests were rerun. The review adapter only changed the reviewer label.

## First Cloud-play failure remains failed

Job **152142134708** completed **149/150**, zero skipped or cancelled tests.
The original log is preserved losslessly in `cloud-play-job-152142134708.log.gz`.
Its decoded SHA-256 is
`d49a7398f928d7b3fc86477b0c95ec71c84c1a58d343f4e0370491b88b1109b9`.

The failing case was `real Snapshot holds survive negotiated keep and expire
during a control-only outage with live frames`. Its initial test browser launch
timed out at the existing 12,000 ms limit, before a Host, page or native lease
scenario existed. The original DBus and Fontconfig warnings do not establish
why startup timed out. The separately corrected peer recovery assertion passed.

Root authorized at most one unchanged selective retry, only after attempt 1
and every producer are terminal and original evidence is retained. **QA did not
invoke a retry.** At the retained observation, five native jobs were still active.
The retry assessment records the original source, artifact producer semantics,
required terminal guards and the dependent aggregate. Timeouts, sandbox,
concurrency, assertions and gate predicates remain unchanged. A later retry must
retain its own attempt and cannot relabel these first-attempt results.

## Scheduling and remaining work

The current PR title selects the smoke channel. The frozen planner functions
project `minutes=[]`; the actual unexpanded endurance job is skipped and no
30- or 60-minute workload was created. The log only records setting the output,
so the receipt distinguishes this source-derived projection from direct output
observation. Per the user's instruction, long endurance is deferred until the
final frozen-source release qualification; its acceptance criteria are retained.

Android/API35/canonical completion, the guarded Cloud retry and the dependent
aggregate are still tracked separately. This component checkpoint does not
establish release or deployment qualification. Stable v0.2.0 and the production Web pin remain
unchanged. All source edits, native failure originals and earlier diagnostics
remain preserved in their existing checkpoints.
