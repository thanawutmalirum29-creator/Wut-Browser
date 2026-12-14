# Canonical timeout evidence and read-only runner observation

The current candidate is still blocked. Original Android run **49393004573** on
`bc3960a` / tested merge `5d59d7d` ended the canonical full-suite command at its
unchanged **1200-second limit**. Raw instrumentation records **32 completed
passes and one unfinished method**, with no runner completion. No canonical
upgrade phase ran. Later device logcat messages are preserved as observations,
not added to the qualifying pass inventory. Root independently checked all
1,160 original archive members, the exact source/tree/parents, shared APK/TLS
bundle, and unchanged parser/validator rejection.

## What the comparison establishes

The same 32 passing methods took **707.189 seconds** in the previous complete
canonical run `49383688332`, versus **1179.292 seconds** now (**1.6676x**).
`verify_original_timings.py` reopens both official ZIPs, checks their published
size/digest and CRC, selects only completed passing raw-XML methods, and
reproduces every compared duration from original TestRunner start/finish rows.
The archived excerpt files contain only those selected log lines and are
explicitly not complete logcats.

The slowdown spans multiple classes and is present in the first Adaptive case
before the two-deletion scenario. Localization took 155.802 versus 258.052
seconds, with five successful scroll gestures in both runs; their recorded
settlement observations total only 5.470 versus 7.935 seconds. That difference
alone does not explain the localization slowdown.

The WebView provider, emulator binary version, API37 image revision and relevant
UI test/helper/collector/workflow bytes match. The retirement implementation did
change. During the matching method windows, sampled main-process PSS medians
were 290,178 and 288,541 KB; sampled main-process CPU medians were 58.35% and
61.86% of one core. These are guest app samples, not whole-emulator/host CPU or
per-game measurements. Renderer attribution is unavailable where a live binding
cannot be verified. Post-timeout CPU snapshots are not compared to the prior
post-upgrade idle state. **The original slowdown cause is not established.**

## The additive change

Source commit `9bde93925ca1c446274cf471288d40359bd7dd1a` adds
`scripts/android_runner_resources.py` and four lines in `scripts/device-tests.sh`.
It observes host CPU model, logical count/affinity, aggregate kernel counters,
load, selected memory values, pressure, conventional cgroup limit/stat files,
and KVM-device availability before and after the existing device sequence.
It reads fixed allowlisted system files; it collects no environment variables,
process arguments, credentials, or network information. Output is atomic.

Each observation is bounded by five seconds and is diagnostic only. Missing
individual files are explicitly unavailable. If the entire command times out or
fails, an absent JSON remains a missing observation even when stderr is empty;
absence never proves unlimited capacity. Hardware, emulator configuration,
test inventory, selectors, instrumentation timeout, acceptance conditions and
original suite exit status are unchanged. The existing impact classifier
includes both files as Android test inputs; its source is unchanged.

Root syntax checks and one local observation passed. An independent agent read
the complete source and ran it once, verifying the exact hashes and shell diff.
That independent execution took 36.624 ms process wall time and 1.003 ms inside
the collector in this container. These values do not measure GitHub runners or
prove that canonical execution is faster. Actual CI observation is pending.

## Evidence boundaries

`observations-and-reviews.zip` preserves all listed original-derived reports,
exact TestRunner excerpts, the reproducibility script, original and independent
failure-binding receipts, and local collector observations/review. The initial
local observation under the earlier scratch filename is retained separately
from the final named collector. Every member is bound by SHA-256 and size and
was compared to its source bytes after CRC verification.

The complete original official ZIPs remain under their recorded Actions
artifact IDs and locally; this small archive does not pretend to contain all
1,160 files. The prior run's complete canonical component does not qualify its
failed isolated profile-upgrade gate. Current isolated shards/upgrades do not
replace this failed canonical run. No main merge or release is authorized by
this diagnostic checkpoint.
