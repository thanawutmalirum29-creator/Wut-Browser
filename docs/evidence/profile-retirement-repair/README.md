# Durable exact-ID profile retirement

This bundle preserves a real pre-upgrade failure and the reviewed repair. It does
not certify a new Android release. Every receipt retains its own source, time,
scope and original failure; older passing lanes cannot qualify changed code.

## Observed failure

Run [49383688332](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49383688332),
attempt 1, tested merge `345e86820ade1cda3abb500bef5fcf3ed64cf3f0` for candidate
`e7a59afcaba550d6e030ef28044087f086403d63`. Isolated profile-upgrade job
`151993236276` failed `verifyIndependentProfilesBeforeUpgrade` at the unchanged
**Retired native profile is absent** assertion. Seed passed. The APK update had
not run. Original artifact `16806157843` is 2,892,555 bytes with SHA256
`51ce58d87ca6bdeaa316fc8980e68ff1e2f2fbc3e00f17fe25fb7b6c14bc650f`.
Root compared all 43 original members before selecting the files here.

The observed sequence was seed process 3593, an ordinary MainActivity process
4899 started to obtain an observable PID, its recorded force-stop, then fresh
preflight process 4993. The app's pending operation was no longer present while
the exact owned retired native profile was still listed. No broad native profile
scan or inferred authorization is acceptable as a repair.

Current official AndroidX/Chromium sources support a possible durability gap
between the provider's live names map and its persisted state. The installed
WebView 145 native preference write was not traced, so this remains a supported
mechanism rather than a claimed observation of its internal write order. The
repair does not depend on a guessed flush interval.

## Repair contract

- Persist authorized `retiredProfileIds` in encrypted session schema 3, together
  with removal of their active tab/profile references and the original operation.
  Keep exact IDs after the pending UI operation is complete.
- Promote only surviving DELETE authorization from schema 1/2 or the legacy
  deletion journal. Never infer an old completed deletion from a native name,
  prefix, absent UI record or unknown profile.
- Reconcile these exact IDs before startup views. Verify names-only absence and
  retain the record even after a live native deletion succeeds. Reserve retired
  IDs against creation, assignment and view creation.
- Recheck a completed DELETE after process loss. A completed CLEAR only finishes
  metadata cleanup; it must never clear newly written account data again.
- Keep retirement IDs monotonic across queued/coalesced/stale snapshots. A cold
  first save authenticates existing disk state on the serialized storage worker.
  Rejected writes use the same ordering and checkpoint contract as valid writes.
- Validate operation tokens, unique ownership, history references and retirement
  conflicts before accepting an ID. Validate raw tab references before invalid
  navigation URLs can be filtered. Preserve corrupt ciphertext and block writes.

The deterministic fault model separates provider live state from delayed durable
state and loses the process between native deletion and persistence. It is a
regression model, not a simulation claimed to reproduce Google's native binary.
Real CI process-stop, profile-name absence, all persistent stores, unrelated
native-profile preservation and APK upgrade assertions remain required.

## Original e7 evidence retained here

| Component | Original result and exact scope |
| --- | --- |
| Isolated profile upgrade | Seed passed; preflight failed before APK update. Original failed raw/JUnit/checkpoint/process-stop files are retained. |
| Canonical API37 | 64 methods: 56 passed, 8 permitted capability skips, no failure/incomplete runner; all nine canonical upgrade phases passed. Root compared 1,313 original ZIP members and ran the unchanged validator. |
| Cross-lane comparison | Still rejected the failed isolated profile-upgrade `device-run` provenance. The canonical pass does not override this blocker. |
| API35 | 38 methods: 36 passed, 2 permitted unsupported-profile skips; WebView124.0.6367.219. Root and independent Web reviewer viewed 33 original required PNGs with XML/member bindings. |
| Published/same-source isolated upgrades | Six original phases passed, with exact shared APK/signing/provider bindings. Not production-signed install-over evidence. |
| Fresh Cloud30 | Eight owned Orbit streams, 61 checkpoints, 1,800,262 ms, 37 source inputs, one dropped signalling POST, seven survivors after selected stop. HTTPS loopback Chromium158, not WAN/game/physical-device performance. |

Canonical manual screenshot review is explicitly pending in its receipt. The
independent primary-shard and API35 screenshot reviews are not substituted for it.
The prior full checkpoint remains available at
[benchmark checkpoint 2e888ea](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/2e888eaf790e4cf5f1718e22f1abe3fd8860897d/docs/evidence/qualification-e7a59af).

## Integration and remaining gates

Author source commit `24201ef69e051fe8c3bb3c8dafd94010123fce9e` has tree
`e5a8a753d15cdc0bba32e618571f6dfcc83c7fc0`. It is published as identical source
tree `b93b1f549f0a06bb4a44ea04a41175844926cea4`. The combined source commit
`3509cbc8ce51ce30ec2872f2e318c17ccc45262e` has tree
`f9082fe0778dd8c0d1b670d97794e2b4e05a80cc`, equal to local integration
`85f806263b8d8862232035c1d5bcdb12197c8da8`. This following evidence/documentation
checkpoint changes no executable input after that compilation.

| Local validation | Observed result |
| --- | --- |
| Author full JVM | 116 passed: 63 core and 53 app, zero failures/errors/skips; 17 exact original XML suites retained. |
| Independent retirement JVM run | 15 passed: 11 fault/ledger cases and 4 metadata cases, zero failures/errors/skips; fresh original XML and 14-second run log retained. |
| Final instrumentation compilation | Passed in 21 seconds after the test-only deterministic writer latch; non-instrumentation inputs remained equal to the full JVM run. |
| Unchanged source/unit inventory validators | Accepted 116 JVM cases; source-derived primary inventory is 66 methods and API35 plan is 40. These are inventories, not new device passes. |
| Exact combined source compile | Passed in 48 seconds, all 19 Gradle tasks executed; ten source hashes matched both approved changes before and after compilation. |

The initial missing-helper-import compile failure remains in `local/targeted.log`.
The independent review's first launch used the wrong default Gradle wrapper cache
and failed before tests; `local/host-independent/setup-failure-note.json` explicitly
records zero qualifying tests. Its later cached-environment execution is separately
bound in `local/host-independent-run2/`. Intermediate source-bound successful logs
are retained but do not supersede final source receipts. The incomplete API35
planning draft is preserved and explicitly superseded by the unchanged-validator
receipt that includes the existing matrix exclusion.

The separately reviewed Host dashboard wording change is included as a distinct
commit in the next qualification candidate. It labels the existing 0.5/1/5 second
refresh periods accurately, calls cached previews last received images, and
identifies stored quality settings. It changes no polling periods, transport or
Host protocol. Its original author/reviewer/compile receipts retain their older
source scope; the combined candidate still needs fresh Android qualification.

The transport benchmark remains on its separate frozen branch. No measurement
driver, pacer or pending benchmark optimization is included in this Android repair.

Before merge: bind fresh candidate/actual merge/tree, original shared inputs,
canonical and all isolated Android lanes, API35, the existing Desktop/Host/Web/
Runtime decisions and required endurance reports. Do not increase deadlines,
skip native absence, retry the same failed source until green or alter the
qualification title to bypass the existing predicates. Production signing,
signed install-over and public download verification remain later release gates.
Main, Stable v0.2.0 and Production Web0.3.5 remain unchanged at this checkpoint.
