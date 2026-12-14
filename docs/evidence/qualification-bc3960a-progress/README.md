# Repaired profile upgrade passed; legacy Snapshot input lease required

PR #31 remains frozen at `bc3960a2084a55c8ece19bce98538d1b87dd790c`, tested merge `5d59d7d09358bd045e29fcc65f8afcc21edab477`, tree `cabb257a0b6f954508b7eedae4782f38c24413ca`. This is a separate evidence checkpoint, not a new candidate, aggregate pass or release.

## Native profile-retirement repair

The original isolated profile-upgrade artifact **16812140578**, 1,860,944 bytes, SHA-256 `19a7aeeb7b0d84cb9bf74c9b5d8c2674e7a3a3208359b88963fb493d32284f06`, is retained byte-for-byte in `profile-upgrade-original.zip`. Root checked its original digest, ZIP CRC and all **54 members**, then reran the unchanged profile/source/provider/shared-input validators in the actual merge checkout.

All three phases pass, one test each, zero failure/skip/incomplete: seed PID3358, preflight PID4933 and verify PID5449. This is the controlled **same-source code12→13** upgrade, not the production-signed code11→12 release gate. Preflight and verify both prove native absence, app-registry absence, removal of the transient operation, and retention of the exact permanent retired profile ID. Eight owned profiles preserve cookies, local storage, IndexedDB, CacheStorage and service-worker evidence; the unknown native profile and closed retained profile remain intact. The old e7 preflight failure stays preserved.

The five primary lanes have **66 unique methods: 58 pass, 8 expected skips**, zero failure/incomplete, matching exact source inventory and original provider/image/shared APKs. Seven skipped methods belong to separately required upgrade phases; the eighth is the explicitly opt-in external Wolvesville smoke. That external smoke was not executed. New real-device-test methods cover cold first-save authenticated retirement metadata, controlled in-flight failed-write ordering, malformed raw references, schema3 serialization and schema2 migration. These are Emulator results, not physical-device or real-account proof.

Root actually reviewed four localization images and five adaptive/tutorial images; the independent Web reviewer viewed five popup and eight profile-language images. Receipts bind every stated original PNG/XML pair and its source. The eleven gaming-control captures and all API35/canonical review are separate tasks at this checkpoint. Do not infer their completion from older candidate screenshots.

## Proven legacy Snapshot defect and isolated repair

An owned bounded reproduction uses the original `createHost`, `launchSnapshot`, `gameInput`, `orderedControl`/client lane and real player. Its only fault is HTTP503 on the owned control route after a confirmed native keydown. Frame handling remains the original handler. Read-only native listeners record trusted events; the browsers retain their sandbox. All 26 executable inputs match the candidate before and after.

After the user-side keyup, the player held-key map is empty, but the Host's native key remains held through **125,309 ms**, while **121 original WebP image responses** renew the same live session. All **35 failed control attempts** preserve the same sequence and command batch. Restoring the control route produces exactly one native keyup and one successful same-sequence acknowledgment, about 2,619 ms later. The same session survives; there are no page errors and cleanup finishes.

This proves an input-lifetime gap during a continuing control-only outage. It does not claim that one transient lost request sticks permanently: same-sequence retries already recover correctly when control returns. The separate fake-Host benchmark is not used to establish this defect.

The repair is isolated in `work/legacy-input-lease-20261215` from exact candidate `bc3960a`. The agreed contract is a server-owned 15-second serialized held-input lease, explicitly advertised by the actual leased launcher using additive per-session `inputLeaseMs:15000`. Old/custom launchers make no lease claim. Negotiating clients renew only while an active key/drag remains held, with one pending heartbeat at most; frame polls cannot renew input. Stop cancels timers, stale expiries recheck the current generation/deadline, late keyups remain idempotent, and keep traffic must not alter user-input ACK metrics or dirty snapshots. Native outage, legitimate long hold, ordering and cleanup regressions plus independent review remain required before integration.

**Merge hold:** do not merge or publish the frozen candidate merely because its current CI becomes green. Keep ongoing qualification as baseline evidence; integrate only the reviewed repair and qualify its exact source through the existing gates.

## Other preserved results and scope

Historical e7 Cloud60 has now completed: original artifact16810478907, all37 source inputs, eight streams,121 checkpoints and3,600,265ms. Root and the independent reviewer passed the unchanged report validator. All seven historical Cloud workloads pass, while the historical run remains failed because of its old profile preflight. None substitutes for new-candidate Cloud30/60.

`observations-and-receipts.zip` contains the unchanged native-input proof, verifier scripts, current primary/profile receipts, visual reviews, exact skipped-method reasons, historical endurance receipt and reversible scratch-space cleanup record. `manifest.json` binds every archived member. Large unrelated Android/installer originals remain identified by their GitHub Actions digests; they are not silently replaced by these receipts.
