## Preview 0.2.1 · 15 Dec 2026, 05:31 Bangkok · merge on hold

[PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) now points to `48af8cdf02594d14f102d06cc6fbf337635c1f7f` from `checkpoint/preview-021-integration-20261215`. Its synthetic merge `9c4943138fe23ad44732e45f5b5da7c77f3c5cf7` has main `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` first and that head second. Both trees match `8b097947776609e5db86ff4c050826031d964758`. #29 and #30 are ancestors. No release or change to Stable 0.2.0 / production Web 0.3.5.

- [Android, Desktop, Cloud 49409267785](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267785), [Web 49409267818](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267818), [Runtime 49409267754](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49409267754) started 22:30 UTC. Read the latest attempt and source decisions before drawing conclusions.
- Includes accepted/committed save ordering, toolbar notice placement, timed localization drags, runner resource measurements, legacy input leases and stricter Cloud ordered-input checks. Old `bc3960a` Cloud 30 and 60 passed, but its API 35 failures and canonical API 37 timeout remain failures. Never promote old measurements to changed inputs.
- New hold. The unified receiver sent queued pre-disconnect input after a delayed ACK across offline/online in both capability fixtures. Verify cancellation on reconnect, legacy down retry and auto-repeat, and whether a rejected stale save can replace queued profile retirement before approving.

Root handles CI, review, integration and Desktop Update Center. Six agents work separately under `work/<name>-followup-021`. Android handles profile safety and recovery, stream handles unified input and Smart Streaming, lease handles native Cloud and legacy controls, desktop handles installers, qa handles independent CI and runner review, bench handles original and follow-up transport measurements. Branches remain local until checkpointed. Keep original 42/45 measurements and three setup failures on `3489549` and the separate diagnostics on `af04d8d`.

Resume with `git fetch origin`, `gh pr view 31`, `gh run view 49409267785`, `git branch -r --list 'origin/work/*' 'origin/checkpoint/*'`. Inspect newer checkpoints before changing the candidate. Recheck each new SHA with the planner and original evidence. Preserve the 1,200 s canonical deadline. Physical Android, iPad, network switching and real reboot checks remain pending per [recovery plan](docs/plan/03-android-recovery.md). No public relay or retired VPS.

The seven categories below retain 2/3, 2/3, 2/3, 2/3, 2/3, 0/3 and 0/3, or **10/21 (47.6%)**. First-stage deliverables 5/7, preliminary testing 5/7, full acceptance 0/7. Neither new distribution has been signed and published.

## แก้คีย์ค้างใน legacy Snapshot · 15 December 2026 04:47 Asia/Bangkok

รับช่วง MASTER TASK ต่อด้วย Root + 3 Subagents จริงตามเพดานระบบ **ยังไม่ Merge main และยังไม่ออก Release** งานนี้อยู่ branch `work/legacy-input-lease-20261215` แยกจาก PR31 candidate `bc3960a2084a55c8ece19bce98538d1b87dd790c` เพื่อซ่อม Preview blocker ที่พบจากการทดสอบ native จริง รายละเอียดและผลต้นฉบับ: [legacy input lease](docs/evidence/legacy-input-lease-20261215/README.md)

### Source, งานที่เสร็จ และหลักฐาน

- Source commit `fb8914d122852b479fe0e1b43c2fd1fa5ac3e342`, tree `bd7ffd8dffefec2d834086e4b0a916d684a4e64c`, parent bc3960a; ผู้เขียน `host_security_qa`, ผู้ตรวจอิสระ `web_streaming`, protocol documentation โดย Root รวม7runtime files+2test files+README ไม่มี Desktop/Kotlin logic เปลี่ยน
- Original125.309วินาทีมี121ภาพจริงไหลต่อขณะ native ArrowRight ยังลง หลังผู้เล่นปล่อยแล้ว control retries35ครั้งด้วยเลขลำดับเดิม ถูกเก็บพร้อมRoot reviewที่ [durable3489549](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/348954961da6e7ebfd9f5771e5e22d8a49908b6f/docs/evidence/qualification-bc3960a-progress) ไม่แก้ต้นฉบับหรืออ้างจาก fake Host benchmark
- Hostมีlease15วินาทีเฉพาะheldinput; ภาพไม่ต่ออายุ จัดnativeinput/cleanupในคิวเดียวและตรวจgenerationก่อนexpiry ปล่อยช้า/คำตอบซ้ำไม่สร้างdown/upซ้ำ หากnative releaseล้มให้ลองปล่อยทุกปุ่มแล้วปิดหน้าเกมที่เปิดเอง ระยะ15วินาทีคือexpiry ไม่ใช่รับประกันเวลาที่nativeoperationจะจบ
- ความสามารถ `inputLeaseMs:15000` เป็นรายเซสชันจากcontrollerที่ประกาศจริง ผ่านinitial/duplicate Snapshot/resumeและauthenticated browserAgent→Gateway; old/customยังไม่มีclaim ตัวเล่นใหม่ส่งkeepทุก5วินาทีเฉพาะactive visible hold จำกัดpendingหนึ่งรายการ ไม่ใช้เป็นuserACK/focus/dirtyframeและไม่เปลี่ยนsequenceของinput
- Targeted native direct และ Agent จริงผ่านทั้งกดคีย์+ลากนิ่ง16.2วินาที/keep3ครั้ง และcontrol-only503ที่ภาพ13เฟรมต่อเส้นทางยังไหล; full command รันซ้ำได้ direct13เฟรม/Agent12เฟรมตามsummaryแยกกัน nativeupเกิดราว15วินาทีจากkeepล่าสุด มีsame-seqretry7ครั้ง ไม่สร้างเกม/sessionใหม่ ไม่ส่งupซ้ำเมื่อACKกลับมา และหยุดtimer/browserเมื่อStop
- Full local `npm test` เดิมรันจริง **124=122pass+2fail**,0skip/cancel,88.676s; ทั้ง12กรณีใหม่ผ่าน ข้อผิดพลาด2กรณีเป็นfull-media `getDisplayMedia` NotSupportedErrorในsandboxed headlessChrome151 และเกิดซ้ำกับexactoriginalbc runtimeในunchangedtestsเดิม ต้องให้proper-Chrome CIผ่านจริง ไม่ถือlocal suiteว่าเขียว
- ผู้ตรวจที่ไม่ได้เขียนโค้ดรัน10กรณีผ่าน10/10และตรวจnative/raw/sourcehashes บันทึกinitial sourceguard setup failureและspec/TAP parser correctionไว้ครบ Finalexpiryharnessเดียวกันรันoriginalruntimeแล้วล้ม3/3ตามอาการเดิม ไม่มีลดassertion/timeout/sandbox/gate
- RootและHostQAตรวจbcCloud30 original16812152775ซ้ำตรงกัน37inputs/61points/1,800,254ms; bcCloud60 job152022439334ยังรอผลจริง นี่เป็นbaselineเดิมที่ไม่รับรองsharedbytesของleasefix

### ทีม สถานะ และงานต่อไป

| Agent จริง | สถานะที่ส่งต่อ |
| --- | --- |
| Root | ตรวจ/รวมsourceหลังreview, ดูAndroid API35 repairและexactnewCI; main/PR/currentStableยังไม่เปลี่ยนเพราะleasecheckpointนี้ |
| host_security_qa | Source leaseถูกcommit, native/direct/Agent/completeCloud originalsครบ, เก็บbc60ต่อ; ไม่มีbrowser/testprocessค้างหลังชุดนี้ |
| web_streaming | Approve7runtimefiles, independent10/10และrawnative proof, ส่งต่อไปตรวจAndroid ordering; benchmark/document guardแยกbranchเดิม |
| android_recovery | เป็นเจ้าของAPI35 failure/repairและcanonical/upgrade originals ไม่ให้ผลคนละsourceแทนรอบใหม่ |

ยังไม่เริ่มfreshCIของleasecommit ต้องรวมกับAndroidrepairและbuildsharedassetsก่อนpushcandidateใหม่ แล้วตรวจactualhead/merge/tree/planner/required30+60ตามระบบเดิม ผลbcไม่ใช่qualificationของleasebytes รุ่นยังAndroid/Desktop/Host0.2.1(code12)และWeb0.3.6; Stablepinเดิมไม่เลื่อน ผู้ใช้รุ่นเก่าที่ไม่ส่งkeepจะรักษาการกดนิ่งเกินleaseไม่ได้หากไม่มีvalidcontrolอื่น ควรอัปเดตplayer/Host/Agent/Gatewayพร้อมกัน ไม่อ้างphysical device,carrier/WANหรือexternal game proof และไม่เพิ่มบริการเสียเงิน

## แก้ลำดับการบันทึก retirement พร้อมรักษาผล CI ที่ล้ม · 15 December 2026 04:51 Asia/Bangkok

**ยังไม่ Merge main และยังไม่ออก Release** รอบนี้เป็น checkpoint แยกบน `work/retirement-write-order-20261215` หลังพบข้อบกพร่องที่ทำซ้ำได้ในลำดับ Store writes ไม่แก้ candidate ระหว่าง CI และไม่ลด timeout หรือ assertion ของอุปกรณ์ หลักฐานที่ต้องรับช่วงอยู่ใน [retirement-write-order](docs/evidence/retirement-write-order/README.md) พร้อม manifest ของไฟล์ต้นฉบับ

### Source, Branch และผล CI เดิม

- Source repair commit `77b471c162ad46db913298f427d332a6d3345dd6`, tree `f81f71f83141246b80ec39532df81798b6993992`, parent `bc3960a2084a55c8ece19bce98538d1b87dd790c` เปลี่ยนเพียง 4 ไฟล์: Core ledger/test และ SessionStore/device test เอกสาร commit นี้ตามหลัง source โดยไม่มี executable input เปลี่ยน
- PR #31 ของผลที่ตรวจคือ head `bc3960a2084a55c8ece19bce98538d1b87dd790c`, actual tested merge `5d59d7d09358bd045e29fcc65f8afcc21edab477`, tree `cabb257a0b6f954508b7eedae4782f38c24413ca`, base/main parent `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`; run `49393004573` attempt 1 เก็บ Git object/parent/source/input bindings จริง ห้ามนำผลนี้ไปอ้างว่า repaired source ผ่านแล้ว
- API35 job `152026052978` ล้มจริง: **40 methods = 36 pass + 2 fail + 2 allowed unsupported-profile skips**, runner จบครบ สอง failures เป็น Gaming fullscreen และ Menu lookup ตามข้อความเดิม ทั้งคู่หมดเวลา 45 วินาที ไม่แก้ selector หรือเพิ่มเวลา Original ZIP `16810814777`, 12,260,143 bytes, SHA `ca18bbae870b827c8a8bb10930d7aad15fea47818b2f70bf1c724449679bbce2`; 783 members และ source/shared inputs/provider ตรวจแล้ว
- PNG ของสอง failures เห็น toolbar แต่ XML ไม่มี descriptions ที่ต้องหาและ parent/child bounds ต่างกัน ภาพ/ลำดับก่อนหน้ามี secure-save-error Snackbar จริง อย่างไรก็ตาม original generic catch ไม่บันทึกชนิดหรือ stack ของ exception จึง **ยังไม่พิสูจน์ exception แรกหรือกลไก accessibility ของ CI นั้นโดยตรง** Store tests เดิมทั้ง 15 methods ผ่านและใช้ directory แยก ไม่มีหลักฐานให้สรุปว่าตัวทดสอบ corruption ส่ง error ข้าม worker
- Canonical job `152026053497` จบ exit 124 ใน full-suite ที่ boundary เดิม 1200 วินาที: **32 completed pass, 0 completed failure/skip, runner ไม่สมบูรณ์ และ 1 incomplete method** คือ `NetworkDeviceTest.failedHttpSubresourceRetainsThePageAndSanitizesItsIssue` ยังไม่รัน canonical upgrade phases ห้ามเติม pass จาก logcat ที่เดินต่อระหว่างเก็บ failure Original ZIP `16811373429`, 16,191,703 bytes, SHA `3362b6d9558149794e86eedf420f6c0aabf8d2c427afcf08d2d5038efad67275`; Root ตรวจ 1,160 members และ unchanged validator ปฏิเสธซ้ำแล้ว
- ส่วนที่ผ่านของ bc ยังเก็บแยกตามจริง: build JVM 116, shared input APK 8 ไฟล์/asset comparisons 128 คู่; primary API37 union 66 = 58 pass + 8 allowed skips; isolated upgrade ทั้งสาม lanes รวม 9 phases ผ่าน การผ่านเหล่านี้ไม่แทน failed API35/canonical

### ข้อบกพร่องที่ทำซ้ำได้และสิ่งที่แก้

Web reviewer คอมไพล์ Core ต้นฉบับ 10 ไฟล์จาก actual tested source แล้วทำลำดับ A accepted → B accepted → writer A พบ `IllegalArgumentException: Retired profile still has active references` จริง ขณะที่ลำดับเขียน A ให้จบก่อนรับ B ผ่าน และ writer B ยังผ่าน สาเหตุคือ ledger เดิมใช้ accepted set เดียว ทำให้การลบ B ที่รับภายหลังย้อนทำให้ snapshot A ซึ่งรับไว้ก่อนหน้าถูกปฏิเสธ Read/flush barriers ของ Store ทำให้ลำดับนี้เกิดได้โดยไม่รับประกัน coalescing เก็บ probe/source hashes/compiler/run log ครบ นี่เป็น exact-source scheduling proof ไม่ใช่การอ้างว่าได้เห็น exception ใน CI เก่าที่ไม่ได้บันทึก

- แยก accepted IDs สำหรับตรวจ submission ใหม่ออกจาก authenticated/committed IDs สำหรับตรวจ owned write ตามลำดับ การยืนยันการลบใหม่ยังกัน stale caller และการใช้รหัสเดิมกลับมา แต่ไม่ย้อนทำให้ checkpoint เก่าที่รับถูกต้องแล้วล้ม
- Publish committed IDs หลัง encrypted atomic write สำเร็จเท่านั้น; failed write ไม่ได้สิทธิ์ durable เพิ่มและยังส่ง genuine error ตามเดิม
- Cold saves ต้องอ่าน/authenticate ข้อมูลเดิมก่อนรับ IDs ใหม่ ใช้คิว noncoalesced จน cold predecessors จบ และ pending counter กัน warm caller แซง ไม่ถือ admission lock ระหว่าง I/O; failed cold proposal ไม่ reserve รหัสอื่นที่ไม่มีสิทธิ์
- คง schema3, encryption, exact-ID native deletion, completed CLEAR non-repetition, ID reservations, existing read barriers และทุก device deadline ไม่มี Gaming/coordinate/cache workaround
- เพิ่ม deterministic device source ที่บล็อก encoder จริงด้วย latch 5 วินาทีแล้วส่ง A → flush/read → B ต้องเห็นทั้งสอง durable checkpoints และไม่มี false storage error อีก control ปฏิเสธ cold proposal ที่ชน disk-retired B แล้วพิสูจน์ว่า active C ที่ถูกต้องยังบันทึกได้ ไม่ซ่อน genuine error

### การตรวจ repair ที่ทำจริงและสิ่งที่ยังรอ

- Author ใช้ existing offline JDK21/SDK/Gradle รัน **119 JVM = Core 66 + App 53**, zero fail/error/skip พร้อม compile instrumentation ผ่าน 1m7s/41 tasks executed เก็บ original 17 XMLs, full log และ compiled fixture class hashes 6 ไฟล์ไว้ครบ
- ผู้ตรวจอิสระ Web ตรวจ original XML ทั้ง 17 และ compiled class metadata ซ้ำ จากนั้นรัน Core retirement **14/14** ใหม่โดยไม่มี fail/error/skip สี่ source hashes ตรง frozen bytes ก่อน/หลังทั้งสองรอบและตรง source commit
- Instrumentation inventory ของ repair เป็น **67 methods**, API35 planned **41 methods** นี่เป็น source/compile inventory ยังไม่มี device execution ของ repair ใน local และยังไม่ใช่ API35/canonical pass
- Root แยกวิเคราะห์ canonical slowdown: 32 matched completed methods ใช้ 707.189s ใน e7 เทียบ 1179.292s ใน bc; provider/image และ relevant fixtures ตรงกัน แต่ไม่มี host CPU provenance จึงไม่สรุปว่าเป็น infrastructure อย่างเดียว หรืออ้างว่า ledger repair แก้ timeout ทั้งชุดแล้ว เก็บ comparison JSON แบบไม่แก้ต้นฉบับไว้ด้วย
- Bundle นี้เก็บ 40 exact members จาก failed ZIPs รวมสอง failure PNG/XML, error-bearing hierarchies, raw instrumentation/XML/summary และ source/provider/input metadata ส่วน original ZIPs ทั้ง 28,451,846 bytes ยังคงใน workspace และ Actions ตามวันหมดอายุ ไม่ใส่ APK/large logcat ซ้ำเข้า Git ไฟล์ manifest ระบุที่มา/hash/CRC และขอบเขต retention ชัดเจน

### สถานะทีมและงานถัดไป

| Agent จริง | เสร็จแล้ว / งานปัจจุบัน |
| --- | --- |
| Root | ตรวจ ordering/cold-authority design; รับ source + evidence commits เพื่อ publish/integrate; วิเคราะห์ canonical duration/readiness ต่อโดยไม่ผ่อน gate |
| android_recovery | Author source `77b471c`, local 119/compile และหลักฐาน failures ครบ; จัดทำ durable handoff นี้ แล้วรับ next exact-head Android qualification |
| web_streaming | Reproduce original scheduling defect; independent frozen review และ 14-case run ผ่าน; ยืนยันขอบเขตที่ยังไม่ได้รันอุปกรณ์ |
| host_security_qa | แก้ control-only outage/input lease ใน branch แยก มี checkpoint `fb8914d122852b479fe0e1b43c2fd1fa5ac3e342`; queued expiry ไม่ใช่ hard completion ของ native await ให้ตรวจ limits ของงานนั้นก่อนรวม |

1. Root รวมเฉพาะ reviewed source/evidence และงาน Host ที่ผ่าน review แล้ว ตรวจ actual new head/merge/tree/planner/shared APK bundle ก่อนรับผลใหม่ ไม่มี agent push candidate เองจาก checkpoint นี้
2. ให้ source ใหม่ผ่าน unchanged API35/canonical/5 primary/3 upgrade gates จริง โดยต้องเห็น new Store ordering method execute คง Gaming assertions และ native retirement/process/storage oracles เดิม
3. เก็บ failures และการวัดเดิมทุกชุดไว้ตาม source; ห้าม retry เพื่อทับผล ห้ามแก้ timeout/selection ให้ข้าม canonical ปัญหา duration ยังต้องวิเคราะห์ต่อแยกจาก repair นี้
4. เมื่อ required reviewed-source CI ครบเท่านั้นจึง preflight main/release/signing/install-over และ normal merge/publish Preview ตามระบบเดิม งาน physical device, carrier/reboot/thermal, installed iPad/Safari และ Stable endurance ยังไม่เริ่มผ่านจากหลักฐานรอบนี้

## แก้การลบโปรไฟล์ให้คงอยู่หลังโปรเซสหยุด · 15 December 2026 04:06 Asia/Bangkok

## ตรวจ original canonical timeout และเพิ่ม host observation · 15 December 2026 04:50 Asia/Bangkok

**ยังไม่ Merge/Release** PR #31 ยัง head `bc3960a2084a55c8ece19bce98538d1b87dd790c`, tested merge `5d59d7d09358bd045e29fcc65f8afcc21edab477`, main `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` สาขานี้ `work/runner-resource-observation-20261215` มีเฉพาะตัวอ่านทรัพยากรและหลักฐาน ไม่ใช้แทน candidate หรือเปลี่ยนเกณฑ์ทดสอบ

- Original canonical run49393004573 จบ124ที่1200วินาที:32pass/1incomplete/ไม่มีrunnercompletionและไม่มีcanonicalupgrades Rootตรวจ1160originalmembersกับsource/sharedAPKs/TLSและunchangedvalidatorแล้ว ผลล้มเหลวยังคงเดิม
- เทียบ32methodที่จบจริงกับcanonicalก่อนหน้า707.189→1179.292วินาที (1.6676เท่า) หลายclassช้ารวมfirstAdaptiveก่อนdelete; provider/image/helper/scriptตรงกัน แต่ไม่มีhostCPUข้อมูลและproductretirementเปลี่ยน จึงยังไม่สรุปสาเหตุว่าเป็นinfraหรือแอปอย่างเดียว ไม่ใช้logcatหลังcutoffเพิ่มpass
- Source local `9bde93925ca1c446274cf471288d40359bd7dd1a` เพิ่มread-onlyhostCPU/affinity/memory/counters/pressure/cgroup/KVMก่อนและหลังด้วยเพดาน5วินาทีต่อobservation ไม่มีenv/argv/network ไม่เปลี่ยนhardware/timeout/selection/acceptance Independentreview+actuallocalobservationผ่าน คงmissingเป็นunavailable; ยังไม่มีผลบนGitHubrunner ดู[หลักฐาน](docs/evidence/canonical-runner-observation-20261215/README.md)
- ทีมจริงRoot+3: Rootintegration/publication+canonicalanalysis; Androidsource4ไฟล์ `77b471c162ad46db913298f427d332a6d3345dd6` ผ่าน119JVM+compile67methods/API35plan41+independent14cases กำลังเก็บdurablehandoff; Hostlease10ไฟล์ `fb8914d122852b479fe0e1b43c2fd1fa5ac3e342` และevidence `0660562030935281bd71af4dd17a7e4d9d08170b` ผ่านdirect+authenticatedAgentnativeและindependentreview แต่fullCloudlocal122/124ยังfailedสองfullmediacasesซึ่งreproduceบนoriginalbc; Webตรวจอิสระทั้งสองแพตช์และกำลังตรวจCIretirementpolicyก่อนpush
- Currentbcprimary66=58pass8scopedskipกับisolated9upgradephasesผ่าน; API3540=36pass2fail2skip, canonicalfailedตามด้านบน ต้องfreshdeviceproofหลังซ่อม Snapshotoriginal125วินาทีheldinputเป็นblockerที่แพตช์กำลังรวม ไม่ให้ผลgreenส่วนอื่นข้ามblocker
- CurrentCloud30ผ่าน8streams/61points/1,800,254ms Root+Hostตรวจoriginal16812152775แล้ว Cloud60ยังทำงานตามปกติ; Web/Runtime/Desktop/Hostreuseผ่านoriginalsourcevalidatorsแล้วแต่ไม่ใช่exact-mainreleaseproof Warmupdiagnosticsแยกสาขาpushถึง `af04d8d757512662d321e62e1002d1e217ea5121` และmatrixเดิมรวมfailuresอยู่ `348954961da6e7ebfd9f5771e5e22d8a49908b6f`

ขั้นต่อไป: รวมเฉพาะreviewedsource+evidenceพร้อมรักษาoriginalงานเก่า ทำfreshCIบนactualmergeของcandidateใหม่ครบทุกgate แล้วค่อยพิจารณาmergeตามexpectedheadและexistingexact-main/signing/signed-upgrade/publicdownloadgates ไม่เพิ่มค่าใช้จ่าย ไม่เปลี่ยนStable0.2.0/ProductionWeb0.3.5 ยังไม่เริ่มfeatureถัดไปจนblockersปัจจุบันผ่าน

ดำเนินงานต่อภายใต้ MASTER TASK เดิมด้วย Root + 3 Subagents จริงตามเพดาน 4 ตัว **ยังไม่ Merge main และยังไม่ออก Release** รอบนี้แก้บั๊กการลบโปรไฟล์ที่พบจาก original CI พร้อมรวมงานข้อความหน้า Host ที่ตรวจไว้แล้วเป็นคนละ commit เอกสารและผลต้นฉบับอยู่ใน [profile-retirement-repair](docs/evidence/profile-retirement-repair/README.md)

### Branch, PR และ Source

- PR [#31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) ใช้ branch `feature/smart-streaming-host` และ title `[qualify-preview-v0.2.1] Smart Streaming, Android Host recovery and verified Web updates` ตามเดิม ไม่มี auto-merge
- Source repair author `24201ef69e051fe8c3bb3c8dafd94010123fce9e` บน `work/profile-retirement-recovery-20261215` มี tree `e5a8a753d15cdc0bba32e618571f6dfcc83c7fc0`; remote source commit `b93b1f549f0a06bb4a44ea04a41175844926cea4` มี tree ตรงกันทั้งหมด
- รวม wording-only จาก `f26adafcea8c842738274f993772262f38876ac7` เป็น remote source `3509cbc8ce51ce30ec2872f2e318c17ccc45262e`, tree `f9082fe0778dd8c0d1b670d97794e2b4e05a80cc` ตรง local integration `85f806263b8d8862232035c1d5bcdb12197c8da8` บน `work/profile-retirement-integration-20261215`
- Commit เอกสารนี้เป็นลูกของ combined source ข้างต้น ไม่มี executable input เปลี่ยนหลัง compile ต้องอ่าน actual PR head/merge/tree และ run IDs หลัง push ใหม่ ห้ามใช้ผล e7 แทน repaired source
- Main ตรวจล่าสุดก่อน integration ยัง `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`; candidate เดิม `e7a59afcaba550d6e030ef28044087f086403d63`, tested merge `345e86820ade1cda3abb500bef5fcf3ed64cf3f0` รุ่นที่เผยแพร่ยัง Stable v0.2.0/code11 และ Production Web0.3.5; candidate Android/Desktop/Host0.2.1, Android code12, Web0.3.6

### บั๊กที่แก้และการตรวจจริง

พบ isolated profile-upgrade job `151993236276` ของ [run49383688332](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49383688332) ล้มที่ `Retired native profile is absent` ใน preflight ก่อนติดตั้ง APK ใหม่ ทั้งที่ seed ผ่านแล้ว Root ตรวจ ZIP16806157843/hash และ43members จากต้นฉบับ พบ pending app operation หายแล้วแต่ native profile รหัสเดิมยังอยู่หลัง ordinary Activity process ถูก force-stop กลไก provider live-state/disk-state ไม่ได้มี native trace จึงระบุเป็น inference ไม่อ้างเวลาบันทึกภายใน WebView ว่าพิสูจน์แล้ว

- Session schema3 เก็บ `retiredProfileIds` แบบ exact-ID ใน encrypted atomic snapshot ตั้งแต่ยืนยันการลบ และคงไว้หลัง pending UI operation เสร็จ เริ่มโปรเซสใหม่จะ reconcile เฉพาะรหัสที่มีสิทธิ์นี้ก่อนสร้าง view ไม่สแกนลบจาก prefix หรือคาดเดา orphan
- Schema1/2 และ legacy deletion queue ย้ายเฉพาะ authorization ที่ยังมีจริง พร้อมเอา references ออกใน checkpoint เดียว ไม่สามารถย้อนสร้างสิทธิ์การลบของ operation เก่าที่สูญหายไปแล้วได้
- DELETE ที่ nativeComplete แล้วต้องตรวจใหม่หลัง process loss; CLEAR ที่เสร็จแล้วไม่ล้างข้อมูลรอบใหม่ กักรหัสที่ถูกลบไม่ให้สร้างหรือ assign กลับ ปล่อย Default/unknown native profiles และข้อมูลโปรไฟล์อื่นไว้ตาม assertions เดิม
- ตัวเก็บ Session รักษารหัสที่ยืนยันแล้วแม้มี stale/coalesced writes; first save ต้องอ่านและยืนยันข้อมูลเดิมบน worker ก่อนเขียน ตรวจ token/ownership/raw tab references ก่อนรับ authorization หรือกรอง URL และจัด failed-write marker ในคิวเดียวกันเพื่อไม่ให้ success เก่าลบความผิดพลาดใหม่
- Author ผ่าน JVM **116/116** (Core63 + App53), zero fail/error/skip; ผู้ตรวจที่ไม่ได้เขียนโค้ดรันใหม่ **15/15** และเทียบ final9source hashes ตรง Root ตรวจโค้ด/ขอบเขต/unchanged gate7files อีกครั้ง
- Instrumentation source มี **66 methods**, API35 plan **40 methods** ตามตัวตรวจเดิม จำนวนนี้เป็นแผน/inventory ยังไม่ใช่ device pass ของ source ใหม่ เพิ่ม regression สอง methods สำหรับ first-save/corrupt ciphertext/ordered rejection และ raw malformed references โดยคง native absence/process timing/storage/unknown-profile oracles เดิม
- คอมไพล์ final instrumentation ผ่าน21s และคอมไพล์ combined source รวม wording ผ่าน48s/19tasks executed จริง ยังไม่ได้รัน Emulator ในเครื่อง local ไม่มีการอ้าง physical-device proof
- หน้า Host เปลี่ยนเพียงข้อความ TH/EN: ช่วงรีเฟรช0.5/1/5วินาที, ภาพล่าสุดที่ได้รับ, ค่าคุณภาพที่ตั้งไว้ ไม่เปลี่ยน protocol/polling/capture/traffic เก็บ original review และ compile ของงานเดิมแยกพร้อมขอบเขตใหม่
- เก็บ first missing-import compilation failure และ independent launch ที่ใช้ Gradle cache ผิดไว้ครบ กรณี cache ผิดรัน testsจริง0กรณี ไม่เอา XML เก่ามานับ จากนั้นใช้ existing offline toolchain และรัน15กรณีผ่านจริง ไม่มีเพิ่ม timeout หรือข้าม gate

### ผล e7 เดิมที่ตรวจเพิ่มแล้ว แต่ไม่ทำให้ทั้งรุ่นผ่าน

Canonical job151993236146 สำเร็จ Root ตรวจ original artifact16807797156/SHA`c686f432b9e195b580eb07e80555b06a33ede1ff668967e4d71dd1ede6814e30` และ1,313members: **64 methods =56pass+8allowedskip**, runnerสมบูรณ์ รวม9upgradephasesใน canonical ผ่าน ตัวตรวจ comparison เดิมยังปฏิเสธ failed provenance ของ isolated profile-upgrade อย่างถูกต้อง ดังนั้น **Android qualification ยังไม่ผ่าน** และ canonical manual visual review ยังไม่ได้ทำครบ ไม่ใช้ภาพของ shard/API35 มาอ้างแทน

API35 original artifact16806803931 ผ่าน **38=36pass+2allowedskip**, WebView124.0.6367.219; Root+Web reviewerดู33PNGจริงพร้อมXML/hash bindingsครบ Separate published-source/same-source lanes ผ่าน6phases ส่วน Cloud30 original16806623880 Root+Host ตรวจ37sourceinputs/unchangedvalidator:8streams,61checkpoints,1,800,262ms, signalling interruption1ครั้งและ7survivorsบน owned Orbit/HTTPS loopback Chromium158 ชุดCloud60ของ e7 ยังรอ final original report ไม่ใช้เวลา clock มาแทนผล และไม่ยกเลิกรอบเก่าขณะส่ง source ใหม่

Web/Runtime/Desktop/Host reuse ที่ planner เดิมอนุญาตมี original-source receipts ใน [checkpoint2e888ea](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/2e888eaf790e4cf5f1718e22f1abe3fd8860897d/docs/evidence/qualification-e7a59af) ต้องตรวจ actual decision ของ source ใหม่ ห้ามสมมติว่าทุกกลุ่ม reuse ได้หรือเปลี่ยน title เพื่อเลี่ยง endurance

### ทีมและงานต่อเนื่อง

| Agent จริง | เสร็จแล้ว / งานถัดไป |
| --- | --- |
| Root | รวม2source commits, ตรวจ10hashes/combined compile, เก็บ e7 failure/passes และ handoff; push reviewed checkpoint ไป PR31 แล้วตรวจ actual new CI/merge source ก่อนพิจารณารวม main |
| android_recovery | Author repair24201efสะอาด,116JVMและinstrumentation compileผ่าน; รับ new build/shared inputs/primary/canonical/API35/สามupgrade lanes พร้อม original artifacts ต่อ |
| host_security_qa | Independent retirement15/15ผ่าน; เก็บ e7Cloud60และตรวจ45case benchmark arithmetic/source/status โดยไม่แก้ source ระหว่างวัด |
| web_streaming | Independent API35 visuals33ภาพแบ่งกับ Root เสร็จ; frozen transport matrix45กรณีบน branch benchmark กำลังจบ ต่อด้วย diagnostic-only revision ใน worktree แยก |

Transport benchmark head `2e888eaf790e4cf5f1718e22f1abe3fd8860897d` บน `work/transport-byte-benchmark-20261215` ยังคงแยกจาก candidate นี้ วัดจริง9rates4–1000kbps ×1/2/4/6/8screens ×30s ผ่าน native TCP pacer shared upload+download และ receiverจริง ไม่ใช่ mock frames ณ snapshot ล่าสุด38/45มี35measured+3setup-failed (`8kbps/2`, `32kbps/6`, `512kbps/4`) ก่อน measured window จึงไม่กำหนด performance result ให้กรณีเหล่านั้น ห้าม overwrite/retryเพื่อทำผลเขียว หลังครบชุดให้เก็บ original45cases แล้วปรับเฉพาะการ serialize baseline ก่อน assertionเดิมเพื่อวิเคราะห์ ไม่เพิ่มdeadline/ลดpredicate ระหว่างวัดมี Android Gradle work ใช้ host ร่วมกัน ผลนี้ไม่ใช่ isolated hardware/WAN/physical-game FPS qualification

### ขั้นตอนถัดไปและงานที่ยังไม่ผ่าน

1. ตรวจ actual new PR head/merge/tree/run attempts พร้อม original SHA/ZIP/source inventory หลัง push; new Android source ต้องผ่าน canonical + isolated5primary +3upgrade +API35และshared input validation จริง หาก CIล้มให้อ่านต้นเหตุและแก้ ไม่รีรัน sourceเดิมเพื่อเอาสีเขียว
2. ตรวจ Web/Runtime/Desktop/Host actual planner decisions และ fresh required Cloud30/60ตามworkflowเดิม ระหว่างรอทำ benchmark diagnostics/analysisบนbranchแยก ห้ามยกเลิกการวัดเก่าหรือแก้ gating predicates
3. เมื่อ candidate ผ่านครบจึง preflight main/PR/tag/release/inflight ใหม่ และ normal merge PR31 ด้วย `[publish-preview-v0.2.1]` จาก expectedhead; ตรวจ actualmain/full CI, existing production signing, cert continuity, signed install-over11→12, APK contents/SHA และ publicdownloads
4. Releaseถ้าผ่านจริงเป็น `v0.2.1-preview` / prerelease / make_latest=false ไม่เลื่อน StableLatestหรือProductionWebpin ยังไม่มี releaseใหม่จาก checkpointนี้
5. Physical Android/iPad/Safari installed PWA, carrier/reboot/thermal, actual authorized external Host/game sessions และ Stable120min acceptance ยังไม่ผ่าน เก็บข้อจำกัดนี้ตาม roadmapเดิม ไม่เปิด paid infrastructure ใหม่หรือ PublicRelay

# Wut Browser · สถานะการรับช่วงงานอัตโนมัติ

## แก้ fixture อ่านสถานะ fullscreen เก่า · 15 December 2026 03:17 Asia/Bangkok

**ยังไม่ Merge หรือ Release** Canonical Android ของ e8f ล้มจริง ต้องให้ candidate ที่แก้แล้วผ่าน required CI ใหม่ทั้งหมด จัดเตรียมบน `work/fullscreen-observation-integration-20261215` จาก durable checkpoint `e0edf4b` รวม author `9023b8c5e03c0226b69aa240e103de9bcc78babb` เป็น local `096d6d4` ก่อนส่ง reviewed exact tree เข้า PR #31 ไม่มีการแก้ source แอปหรือผ่อน gate

### ความล้มเหลวที่รักษาไว้และแพตช์จริง

- Run49374819338/job151960506092 canonical ล้ม `SystemFullscreenNotice.awaitAcknowledged` ใน Adaptive fullscreen test และถูก wrapper1200วินาทีตัดขณะยังไม่ครบชุด Original artifact16803936464/14,940,546bytes/SHA25691f4715b…73bb4 ผ่านการตรวจ1,150members/source/APK/signature/imageจริง ตัว parser เดิมรายงาน29completed=28pass+1fail,1incomplete และ runnerCompleted=false ห้ามนำlogcatหลังtimeoutมานับเติมให้ผ่าน
- Raw device log แสดง tapปุ่มGotitจริง19:47:03.366, OSแจ้งconfirmationเปลี่ยน19:47:05.505 ระหว่างaccessibilityobservationที่ยาวถึง19:47:16.151 โค้ดเดิมอ่านsettingก่อนobserveและนำค่าเดิมไปตัดสิน; GamingControlsภายหลังสี่phaseอ่านconfirmedเดิมโดยไม่แตะซ้ำ ค่าreadbackของiterationที่ล้มไม่ได้ถูกเขียนออกมา จึงระบุstale-readcauseเป็นข้อสรุปจากหลักฐาน ไม่อ้างว่ามีค่าที่ไม่ได้เก็บ
- Authorเปลี่ยนเฉพาะ `app/src/androidTest/java/dev/wut/browser/fixtures/SystemFullscreenNotice.kt` ให้อ่านexactconfirmationหลังobserveและเก็บfailurejournalจริง คง15s start-attempt budget,5s stale-observer window,100ms poll,1s UIidle,one physicaltapและexactconfirmed+noticeabsentทั้งหมด ไม่เขียนsecure setting ไม่เพิ่มtimeout ไม่เปลี่ยนvalidator/collector
- Compile instrumentationผ่าน57s/33tasks ผู้ตรวจอิสระยืนยันactualcompiledclassesกับsourceSHA `d79a53e07bbe7bb49f343d97a0c05cebef75d49a8dc3e34cb23b8d1aafc8d8ae` และRootตรวจdiff/unchangedgate/ไฟล์ที่รวมตรงกัน นี่ยังไม่ใช่ผลทดสอบdeviceของแพตช์ใหม่
- แยกตรวจwhole-suite slowdown:118 app/core filesและ10harness/buildfilesตรงold8620, emulator/provider/fingerprintตรง;27matchedpassingmethodsใช้1077.894sเทียบ783.750sเดิม=1.3753เท่า ยังไม่พิสูจน์สาเหตุinfraเดียวและไม่บอกว่าการแก้helperแก้1200s cutoffแล้ว

ดู [original failure / chronology / review / compile / ขอบเขตที่ยังค้าง](docs/evidence/fullscreen-observation-repair/README.md) และhashmanifest ไฟล์เก่าและสถานะล้มเหลวยังอยู่ครบในoriginalZIPs

### งานที่เสร็จเพิ่มบน e8f และงานที่กำลังรอ

- API35original38methods=36pass+2allowedunsupportedskips,Rootตรวจ859membersและsource/sharedinputs/providerซ้ำแล้ว พร้อมvisualreviewไทย/อังกฤษ ไม่เอาผลe8fมารับรองnewhelperอัตโนมัติ
- e8f30minผ่าน8streams/61points/1,800,255ms ผู้ตรวจและRootตรวจoriginalZIP/all37hashes/ทุกcheckpointตรงกัน e8f60minยังทำงาน ไม่cancelหรือretryรอบเดิม
- Old862060minจบ3,600,265ms/121points/all7Cloudworkloadsผ่านแล้ว ถือเป็นhistoricalคนละsource ไม่ทิ้งงานเดิมหรือใช้แทนheadใหม่
- Source auditไม่พบreleaseblockerเพิ่มในDesktop/Host/Web: productionbaseline0.2.0/code11, candidate0.2.1/code12; full30/60ตามPreviewtitleยังบังคับรันใหม่และmodeincrementalไม่ผ่านexact-mainreuse ต้องยอมให้pipelineทดสอบใหม่ตามจริง ไม่เปลี่ยนpredicate/titleเพื่อเลี่ยง
- งานP2ข้อความหน้าHostเสร็จและPushแยกแล้ว `work/host-dashboard-wording-20261215` → `f26adafcea8c842738274f993772262f38876ac7` (localc65e9bb/tree1b7a8ef4): แสดงqualitysetting,ภาพล่าสุดที่ได้รับและrefreshinterval0.5/1/5วินาที คงทุกtiming/protocolและผ่านcompile ยังไม่รวมในfixturecandidateนี้

### สถานะทีมและขั้นต่อไป

| Agent จริง | งานปัจจุบัน |
| --- | --- |
| Root | รวมapprovedfixture+หลักฐานและPushcandidateใหม่ด้วยleaseจากe8f; ตรวจactualsource/run/plannerทุกตัวก่อนรายงานผล; mainยังไม่ขยับ |
| android_recovery | Author fixture; เก็บcanonicalfailure+comparisonครบ รับfreshAndroidCIและวิเคราะห์หาก1200sหรือdevicecaseยังล้ม |
| web_streaming | Independentfixture/compile reviewผ่าน; ดูWeb/Runtime actualdecisionใหม่ และเก็บwordingbranchที่reviewedแยก |
| host_security_qa | เก็บe8f60minต่อและตรวจnewhead30/60/Desktop/Hostกับactualplannerreceipt ไม่อนุมานreuseจากhashอย่างเดียว |

ยังมีRoot+3subagentsจริงตามเพดาน4ตัว เมื่อexactcandidateผ่านครบจึงpreflightmain/PR/tag/release/inflightใหม่ ใช้normalmergeพร้อม `[publish-preview-v0.2.1]` แล้วคงactualmain/CIattemptsจนsignedupgrade/publicdownloadsผ่าน สร้าง `v0.2.1-preview` แบบprerelease ไม่เปลี่ยนLatest/ProductionWebpin PhysicalAndroid/iPad/carrier/reboot/gameplayและStable120minยังไม่ผ่าน ไม่มีบริการเสียเงินหรือPublicRelayใหม่

## ตรวจ Windows และ Web ชุดใหม่ผ่าน · 15 December 2026 02:57 Asia/Bangkok

รับช่วงและพัฒนาต่อภายใต้ Master Task เดิม บันทึกบน `work/qualification-handoff-e8f1865` แยกจาก candidate ที่กำลังวัดต่อเนื่อง **ยังไม่ Merge หรือ Release** PR #31 head `e8f1865254747eedafc91aae21e75458a8c97391`, tested merge `abfa0ea4c3b632026102905c2cb7ca8a68dcfc30`, full tree `0bd2d5b1fe9e7e67634b1d74b088df4d8a5cc8c6`; main ยัง `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` ตาม snapshot ก่อนหน้า ต้องอ่านใหม่ก่อน merge

### งานที่เสร็จและหลักฐานจริง

- ส่ง reviewed source เข้า PR #31 แล้ว และตรวจ remote full tree ตรง local `172e855` ทุกไฟล์ เก็บ local lineage ไว้ใน `checkpoint/capture-integration-local-172e855` และ branch `work/capture-integration-20261215` ไม่มี force push
- Windows/Linux ของ [CI49374819338](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49374819338) ผ่านจริง **69/69 ต่อ OS** รวม regression จับภาพทั้ง 9 กรณี, native app/profile restore, navigation/network/vault และ installer launches Root ตรวจ original ZIP ทุก member พร้อม source/environment/fingerprint และ validator เดิมซ้ำแล้ว บั๊ก Windows ของรอบก่อนจึงมีผล CI ใหม่ยืนยัน ไม่ใช้เฉพาะผล local มาอ้าง
- Cloud Host ผ่าน28 tests/TURN/HTTPS/WSS/Caddy, Cloud Play112/112 และ smoke1/2/4/6/8streamsผ่าน รอบต่อเนื่อง30/60นาทีของ e8f ยังรอ original final reports
- [Web49374819542](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49374819542) attempt2 และ [Runtime49374819324](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49374819324) attempt1ผ่าน **8+4กลุ่ม** ทั้ง reviewer และ Root ผ่าน unchanged aggregate verifier พร้อม original artifacts/source binding โดย WebKit cloud attempt1หมดเวลาระหว่างดาวน์โหลด Ubuntu dependency ก่อน product tests Rootรันซ้ำเฉพาะ jobนั้นหลังดูlogจริง Fresh job151967393568ผ่านและใช้artifact16801648489ของattempt2 ส่วน8copied jobsตรวจเวลา/runner/stepsตรงoriginalattempt1 ไม่มีเปลี่ยนsource/timeout/gate
- Webทดสอบจริงสามengines: Cloud video1280×720/snapshot640×360/input ACK, UpdateCenter8stepsต่อengine, LocalRuntime229assertionsต่อengineพร้อม503→200และ11recoverycontrols, static7suitesและtrustedpointerregressionผ่าน เก็บfailed574byteartifactแยก ไม่ใช้เป็นqualifyingevidence
- Android JVM101/101, lint0errors, actual sharedAPKs/signers/assetsผ่าน; primaryAPI37ห้าสายงานครบ64methods=56pass+8allowedskip, upgradesสามสายครบ9phasesไม่มีfail/skip Rootตรวจ8originalZIPและ1,369extractedmembersซ้ำพร้อมprofile/migration/inputvalidatorsเดิม Canonical/API35ยังต้องตรวจต่อ ไม่ใช่production-signedupgrade
- Pagesdeployอัตโนมัติจากe8fเป็น `c0149f1d-0ed2-46d7-bd12-c3ff9ad8c29b` สำเร็จ27วินาที [Previewจริง](https://c0149f1d.wut-browser-web.pages.dev/) และbranchaliasตรงnewCI74files/1,916,563bytes/shell73c64f71aba5e421fce75e13ทั้งคู่ ผู้ตรวจ+Rootตรวจ146publicpayloads/header rules/manifestbefore-afterครบ ProductionpinและLatestเดิมไม่เปลี่ยน
- หลักฐานรวม [qualification-e8f1865](docs/evidence/qualification-e8f1865/README.md) เก็บexactreceipts+hashmanifest ไม่แทนoriginalZIPsหรือreleasevalidator สถานะpendingในreceiptเก่ารักษาtimestampเดิมไว้

### กำลังทำและข้อจำกัดจริง

| Agent จริง | งานเสร็จ / งานปัจจุบัน |
| --- | --- |
| Root | รวมและPushsource, ตรวจWindows/Linux/Host/Web/Androidshardsอิสระ, LivePreviewและhandoff; รอrequiredgatesแล้วpreflight/merge/releaseตามเดิม |
| android_recovery | Build/sharedinputs/64primarymethods/9upgradephasesผ่าน; ตรวจAPI35+canonical+equivalenceต่อ |
| host_security_qa | Nativepackages/Host/smokeผ่าน; เก็บold8620และnewe8fenduranceต้นฉบับ, ตรวจrelease readinessแบบreadonly |
| web_streaming | Web8+Runtime4/full74filedist/live2originsผ่าน; ตรวจgapของMasterPlan/SmartStreamingแบบreadonlyโดยไม่เปลี่ยนcandidate |

มีRoot+3subagentsจริงรวม4ตามเพดานแพลตฟอร์ม การทดสอบ e8f30นาทีเริ่มjobประมาณ19:38UTCและ60นาทียังวัดอยู่ ห้ามใช้เวลาclockแทนfinalreport, ห้ามยกเลิกรอบเดิมหรือretryAPI35ของold8620เพื่อมารับรองheadใหม่ ระบบพื้นที่ชั่วคราวเคยเต็มระหว่างดาวน์โหลดAndroid ไม่มีCI/productfailureจากเหตุนี้ เก็บpartialไว้แยกและตรวจoriginalก่อนแตกใหม่ คืนพื้นที่เฉพาะสำเนาตัวติดตั้ง/APKเก่าที่เทียบSHAตรงกับoriginalZIPที่ยังเก็บไว้แล้ว ไม่ลบsource/history/userdata/originalevidence

### ขั้นถัดไป / ยังไม่เริ่มรับรอง

1. รอoriginalAPI35/canonical/shard-equivalenceและ30/60minของe8fผ่านครบ แล้วใช้validatorเดิมตรวจsource/run/attempt/digestทั้งหมด
2. อ่านmain/head/PR/tag/release/inflightใหม่ก่อนmergePR31ด้วย `[publish-preview-v0.2.1]` ตามอำนาจผู้ใช้ แล้วตรึงactualmainเพื่อbuildpackagesใหม่และreleasepipelineเดิม ห้ามmergePR30ก่อนหรือเอาPRbinaryไปลงproductionkey
3. ตรวจproductionAPKsignature, install-over0.2.0code11→0.2.1code12, protectedreleaseและpublicdownloadทุกasset เผยแพร่เป็น `v0.2.1-preview` / prerelease / ไม่ตั้งLatest ไม่เปลี่ยนProductionWebpin
4. PhysicalAndroid/iPad, carrier/OSreboot/externalgameplay/authorizedexternalHost และStable120minยังไม่ผ่าน ขอบเขตงานต่อไปอยู่ในMasterPlan/Issue3 ไม่เช่าVPS/เปิดPublicRelay/สร้างCloudPhoneเอง

## รวม capture repair และแก้ Preview deployment · 15 ธันวาคม 2569 เวลา 02:35 น. ไทย

งานยังต่อเนื่องภายใต้ Master Task เดิม Root รวมแพตช์ใน `work/capture-integration-20261215` จาก checkpoint `865d28e` แล้ว **ยังไม่ Merge หรือ Release** ต้องส่ง exact source ใหม่นี้เข้าระบบ qualification ของ PR #31 และอ่าน original results จริงก่อนตัดสินใจ Main ยังเป็น `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`; published baseline ยังคง v0.2.0/code 11 และ Production Web 0.3.5 ไม่มีค่าใช้จ่ายหรือระบบภายนอกใหม่

### งานแก้ที่รวมและตรวจแล้ว

- Capture author `e333dee9e31bae53b759cc7b9fc6eecc1b8dbf86` รวมเป็น local `a13a121`: แยก capture CDP ออกจาก primary input/touch/screencast, ยกเลิกเฉพาะ read ของ document เก่าทันที, จำกัด retiring attachment/session หนึ่งชุด, กัน late result/cleanup และปล่อย pending waiter เมื่อ close คง health/operation bounds 8/18 วินาทีและ genuine-hung-renderer recovery เดิม
- Harness finite-history เดียวกันล้มบน untouched `8620e2b` หลัง 18,544 ms แต่ผ่านหลังแก้ใน 772 ms โดยเก็บสอง pages/profiles เดิมและรับภาพใหม่ 231 × 180 ที่ actual viewport 901 × 701 ผู้ตรวจอิสระผ่าน 12 focused cases รวม trusted keyboard/touch, primary CDP screencast ต่อเนื่อง, same-document retention และ close ระหว่าง cleanup
- Combined local Host gate ต้องรายงาน **15 ผ่าน / 1 ล้มเหลว / 0 ข้าม**: unchanged egress test เรียก native `os.networkInterfaces()` ไม่ได้ใน environment นี้ และ direct OS diagnostic ทำซ้ำได้ ไม่มีการปลอม network interface, ข้าม assertion หรือเพิ่ม timeout ผล local ไม่แทน fresh Windows CI
- Prebuilt author `8eb9c44a6f2a1e9128b065f8cf91c4103f66f7f6` รวม local `02477ed`: เพิ่ม read-only mount ของ `capture-lifetime.mjs` ใน pinned runtime overlay พร้อม import-closure regression ต้นฉบับล้มจริง `ERR_MODULE_NOT_FOUND`; หลังแก้ actual Node linking และ installer tests 3/3 ผ่านทั้งผู้เขียนและผู้ตรวจอิสระ Image/Caddy pins และ network/security controls เดิมไม่เปลี่ยน ไม่มีการอ้างว่ารัน Docker จาก offline linker
- Root เทียบหก source hashes ตรง independent approvals, Python CI decision tests 69/69 และ helper 8/8 ผ่าน การตรวจ inventory พบสอง generated helper case names ไม่ถูกบังคับรายชื่อโดย validator เดิม ผู้เขียนแก้เฉพาะ declarations เป็น literal ใน `0bea0ec3a2c3c618c3b4a6f5d5dd1fc57d4c0ca8` (รวม local `97450c9`), รักษา assertions เดิมและทดสอบ8/8ผ่าน Web ตรวจอิสระแล้วว่า inventory เดิมบังคับครบทุกชื่อ ไม่แก้ validator หรือทำ gate อ่อนลง
- หลักฐานเดิมทั้งหมดอยู่ใน [capture repair bundle](docs/evidence/desktop-capture-repair/README.md) พร้อม hash inventory, raw original failures และ independent reviews การเปลี่ยนชื่อ declaration ต้องมี receipt แยกจาก e333dee

### ผล qualification ของ source เดิม 8620e2b

- Web/Runtime ครบและตรวจ original ZIP 14 ชุดแล้ว; Linux 60 tests, native package launches, vault/navigation, bundled Web 74 ไฟล์ และ Cloud Host 28 tests/TURN/Direct/Caddy ผ่าน original validators และ source/digest binding
- Android JVM 101/101, app/test APKs, shared immutable input APKs/signers/assets ผ่านการตรวจจริง API37 primary ห้า shards มี 64 methods = 56 ผ่าน + 8 deliberate allowed skips; isolated upgrade ทั้งสาม lanes ผ่าน 3 phases ต่อ laneพร้อม marker/storage/fresh-process/profile/signer checks
- Canonical API37 job `151931729028` จบสำเร็จ 19:31:40 UTC; agent ตรวจ original artifact `16801226295` กับ digest/CRC, raw status/XML, full source inventory, nine upgrade phases และ canonical/shard equivalence ผ่านแล้ว API35 ยังมี **0 methods** เพราะ SDK image ZIP preparation ล้มก่อน boot; original failure และ GitHub 403 สำหรับ targeted retry ขณะ workflow ยัง active ถูกเก็บไว้
- Original 30-minute job `151928585634` ผ่านและตรวจ artifact `16800337228` แล้ว: 8 streams / 61 checkpoints / 1,800,263 ms, source merge `cd47e3c`/tree `8d924b5` และ 37 input hashes ตรง ทุก stream frames/bytes ก้าวหน้า validator เดิมผ่าน รอบ 60-minute job `151928585504` ยังทำงาน ไม่ยกเลิกและไม่แทนด้วยหลักฐาน historical `34632d1`
- Windows เดิมยังล้ม network Forward navigation เก็บ artifact/log ไว้ครบ ต้องให้ Windows ของ repaired source ใหม่พิสูจน์ผลจริง ก่อนบอกว่าแก้ Windows สมบูรณ์

### Live Web พร้อมตรวจบน source 8620

Root พบ Pages เคย skip exact candidate เพราะ watch paths มีเพียง `web/*` ทั้งที่ Web build ใช้ shared receiver ใน Android assets จึงบันทึกและตรวจ settings เป็น `web/*` และ `app/src/main/assets/cloud/*`, retry exact skipped commit ด้วย dashboard เดิม Deployment `a666e7d9-ff9f-41e0-a9cd-047b1d263ee2` สำเร็จ 46 วินาที เวลา 02:18 น. ไทย ทั้ง branch Preview และ immutable origin ให้ shell `73c64f71aba5e421fce75e13`

Web reviewer ตรวจ 73 public files / 1,915,675 bytes ต่อ origin ผ่าน HTTPS ปกติ Root ตรวจ raw responses ทั้ง 146 ชุดเทียบ frozen distribution และ actual header rules อีกครั้ง CSP/worker/no-cache/immutable policies ตรง ส่วน root `/` เป็น `public,max-age=0,must-revalidate` ตามจริง เก็บ old-build mismatch และ initial header-oracle correction ไว้ Browser จริงรับ waiting update แล้วสลับ Preview 0.3.6 → Stable 0.3.5 → Preview 0.3.6 โดย saved website/profile/language/theme/performance preferences ยังอยู่ นี่เป็น browser-tab evidence ไม่ใช่ installed Safari/iPad หรือ gameplay [รายละเอียดและต้นฉบับ](docs/evidence/live-preview-8620/README.md)

### ทีมและขั้นถัดไป

| Agent จริง | สถานะและหน้าที่ถัดไป |
| --- | --- |
| Root | รวม source/evidence, handoff, root review และส่ง reviewed exact tree เข้า PR #31; ตรวจ CI ใหม่และแก้เฉพาะต้นเหตุจริง |
| host_security_qa | Capture author; literal test inventory ผ่าน8/8และ independent approvalแล้ว; เฝ้า original 60-minute lane และรักษา source identity |
| android_recovery | Prebuilt mount author; canonical/shards/upgrade ผ่าน review; เก็บ Android receiptsครบและรับ source ใหม่เมื่อเริ่ม CI |
| web_streaming | Independent capture/prebuilt reviewer; อนุมัติ final integrated `97450c9`, หก source hashes, literal inventory และ packaging/component closure แล้ว; รับ Web/Runtime CI ใหม่ |

Root + 3 subagents รวม 4 ตามเพดานจริง หลังส่ง source ใหม่ workflow concurrency แยกตาม SHA และ `cancel-in-progress:false` จึงไม่ยกเลิกงานวัดเดิม ห้ามนำ source เก่ามาอ้างครบ candidate ใหม่หรือแก้ title/predicate เพื่อหลบ gates หาก reuse ที่ระบบเดิมอนุญาตไม่ผ่านต้องรันตามเดิมทุกส่วน

หลัง exact repaired candidate ผ่านทุก required gate จึงตรวจ main/head/PR/tag/release/inflight ใหม่และ merge PR #31 ด้วย marker `[publish-preview-v0.2.1]`, ตรวจ actual main SHA, production signing/install-over 11 → 12 และ public downloads ตาม pipeline เดิม Release เป็น `v0.2.1-preview` / prerelease / ไม่เปลี่ยน Latest หรือ Production Web pin งาน physical Android/iPad, carrier changes, reboot/gameplay, external authorized Host และ Stable 120-minute acceptance ยังไม่ผ่าน ต้องรักษาขอบเขตนี้และไม่สร้าง paid infrastructure

## Qualification ยังไม่ผ่านครบ · 15 ธันวาคม 2569 เวลา 02:12 น. ไทย

งานยังดำเนินต่อภายใต้ Master Task เดิม บันทึกนี้อยู่บน `work/qualification-handoff-8620` เพื่อรักษาหลักฐานโดยไม่เปลี่ยน candidate ระหว่างการวัดต่อเนื่อง **ห้าม Merge หรือ Release `8620e2b` ในสถานะนี้** พบปัญหาจับภาพของ Desktop Host ที่ทำซ้ำได้ และกำลังแก้ใน worktree แยกโดยมีผู้ตรวจอิสระ ไม่ลด assertion หรือเพิ่ม timeout เพื่อให้ผ่าน

### Source และผลที่ตรวจแล้ว

- PR #31 ยังเป็น head `8620e2b2ab386df03d783b14994a0452175f39b3`, tree `8d924b5507a4cb36861de7840aad7fd6e129c813`, main/base `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` และ actual tested merge `cd47e3cb5d0c227f368e7b36bba1d9f356266f31` ซึ่งมี parents และ full tree ตรงกัน ไม่มี auto-merge
- [Web CI 49366700881](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700881) และ [Runtime CI 49366700783](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700783) สำเร็จ ตรวจ original ZIP 14 ชิ้นกับ GitHub digest/size, source receipts และ Web dist 74 ไฟล์แล้ว ตัวตรวจ aggregate เดิมผ่าน Web 8 และ Runtime 4 กลุ่มโดยไม่เปลี่ยน predicate หรือสร้างข้อมูลการทดสอบแทน
- Web static ผ่าน 7 suites; CloudPlay ทั้งสาม engines ถอดรหัส video 1280 × 720, snapshot 640 × 360 และ keyboard ACK ได้ Update Center ผ่าน 8 ขั้นต่อ engine และ Local Runtime ผ่าน 229 assertions ต่อ engine รวม controls การกู้คืน 11 แบบ ส่วน prototype host 55 และชุด browser 80/226/218/93/48 ผ่านตามขอบเขตเดิม ไม่ใช่การรับรองอุปกรณ์จริงหรือ WAN
- [Android/Desktop/Cloud CI 49366700829](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49366700829) ยังทำงานอยู่ Android JVM 101/101, build app/test APK, immutable shared inputs, signatures, ZIP CRC และ bundled source assets 128 คู่ตรง exact source ผ่านการตรวจอิสระแล้ว Online lint 0 errors / 86 warnings / 2 hints
- API37 หลาย shards ผ่านสถานะ CI แล้ว ส่วน canonical และสาม upgrade lanes ยังต้องตรวจ original artifacts และ method inventory ก่อนสรุป Device qualification ไม่ได้ผ่านครบ
- CloudPlay 112/112 และ smoke 1/2/4/6/8 streams ผ่าน validator/inventory/source hashes/digests ทั้งหมด รอบต่อเนื่อง 30/60 นาทีของ head นี้ยังวัดอยู่ ห้ามแทนด้วยรอบเก่า
- Historical `34632d1` จบ 60 นาทีแล้ว: original artifact `16798267414`, SHA256 `da5b9638eaf041fb36852a04edda6e686f77c6bb95d5f4d87d832656addede7d`, 121 points / 8 streams / 3,600,288 ms; frames และ bytes ก้าวหน้าทุก stream, identity เดิม, ไม่มี replacement launches ตัวตรวจเดิมรับครบทั้ง 7 workloads แต่ผลนี้ไม่ใช่หลักฐานของ receiver ใหม่

### ปัญหาที่กำลังแก้และข้อจำกัดจริง

1. Windows job `151928236331` ผ่าน unit 60/60 และ native app/lazy-restore แต่ล้มใน network smoke ที่ `first.waitForURL('**/next')` หลัง Forward (`desktop/test/network-smoke.mjs:100`) เพราะ original page ถูกปิด เก็บ original artifact `16797517155` และ log ไว้แล้ว
2. Linux local diagnostic บน source `8620e2b` ทำ Navigate → Back → Forward → Reload เพียงรอบเดียวเสร็จภายใน 529 ms แต่ `Page.captureScreenshot` ที่เริ่ม 445 ms ค้างต่อจน frame deadline 18 วินาที แม้ renderer health probes ผ่านที่ประมาณ 10 วินาที ไม่มี persistence failure จึงพบข้อบกพร่องจริงที่ browser recovery ปิด renderer ที่ยังตอบสนอง หลักฐาน Windows เดิมไม่มี CDP trace จึงยังไม่อ้างว่าพิสูจน์สาเหตุ Windows ได้ทั้งหมด
3. Host author ได้รับมอบหมายแก้ capture-specific CDP lifetime ใน `desktop/host/browser.mjs` และ helper/tests ที่จำเป็น: ยกเลิก read ที่ถูก document navigation ทำให้ใช้ไม่ได้, กัน delayed attachment/late result/cleanup ของ lifetime เก่า, ปล่อย surface queue และคง primary input/touch/screencast CDP ไว้ ไม่เปลี่ยน health/operation deadline 8/18 วินาที และไม่ serialize input/navigation ตามหลังภาพ ผู้ตรวจอิสระเป็น Web agent ต้องมี fresh-frame/same-profile และ genuine-hung-renderer controls ก่อนรวม แล้วตรวจ Windows CI ใหม่
4. API35 job `151931728726` ล้มก่อน boot emulator: `sdkmanager` เตรียม system image แล้วอ่าน ZIP ไม่ได้ (`Error reading Zip content from a SeekableByteChannel`) มี 0 instrumentation methods และไม่มี product assertion failure เก็บ original log 182,408 bytes, SHA256 `80fc1cc8e67df03c9ce57fe0ca5c4ff21a731a1c98979d0a6e5b17126e854364` Root ขอรันซ้ำเฉพาะ lane นี้แล้ว แต่ GitHub ตอบ 403 ว่า workflow ยังทำงานอยู่ รอให้จบก่อน ห้ามยกเลิกรอบต่อเนื่องหรืออ้อมข้อจำกัด
5. ตรวจ live branch Preview ด้วย HTTPS ปกติแล้วยังได้ shell `078b2da0a4186bd3494bc3c0` เก่า ไม่ใช่ `73c64f71aba5e421fce75e13` ของ candidate ใหม่ จึงหยุดการเทียบ asset เพื่อไม่ปน build Root ต้องตรวจ deployment จริงก่อนอ้างว่า Web ใหม่ออนไลน์แล้ว Production Web pin ยังคงเดิม

### ทีมจริงและงานถัดไป

| ผู้รับผิดชอบ | งานที่กำลังทำ |
| --- | --- |
| Root | รักษา candidate/main, ตรวจ deployment, PR และบันทึกส่งต่อ, รอ independent review แล้วรวมเฉพาะ patch ที่ตรวจครบ |
| host_security_qa | ผู้เขียน capture-lifetime fix พร้อม original negative controls; เก็บ Linux/Host และ 30/60-minute artifacts ของ run ปัจจุบัน |
| web_streaming | ตรวจ capture fix อิสระและ cancellation/primary CDP; Web/Runtime aggregate ตรวจครบแล้ว; บันทึก live Preview mismatch |
| android_recovery | ตรวจ API37 canonical/shards/upgrade และ shared inputs จริง; เก็บ API35 setup failure และรอ targeted retry ตาม lifecycle ของ GitHub |

ยังมี Subagents จริง 3 ตัวกับ Root รวม 4 ตามเพดานแพลตฟอร์ม ไม่มีการเริ่มระบบทดแทนหรือทิ้งงานเดิม ข้อมูลล่าสุดและ compact evidence อยู่ใน `docs/evidence/qualification-8620/` ส่วน original job/artifact logs อยู่ใน run links ข้างต้น หลักฐาน failure ยังคงเดิมทุกชุด

เมื่อ patch ผ่าน review ให้บันทึก exact source/hashes และใช้ qualification ตาม workflow เดิม ไม่เอาผลคนละต้นไม้ไฟล์มาอ้างครบชุด หลังทุก gate ผ่านจึงตรวจ main/head/tag collision ใหม่และ normal merge PR #31 ตาม `[publish-preview-v0.2.1]` จากนั้นคง exact-main, signing, production install-over 11 → 12 และ public-download verification Release ยังเป็น `v0.2.1-preview` / prerelease / ไม่เปลี่ยน Latest งาน physical Android/iPad, real carrier/reboot/gameplay และ Stable 120-minute acceptance ยังไม่ผ่านและต้องแยกขอบเขตไว้

## Candidate รวมครบก่อน qualification ใหม่ · 15 ธันวาคม 2569 เวลา 01:55 น. ไทย

การแก้ concrete follow-up ทั้งหมดผ่าน development gates และ independent review แล้ว Root รวม receiver ต้นฉบับ `92b49f5ffe3f05ec8b998ed0366c1a02b13aafa1` เป็น local `239aebbd42456b53f656b5f365381540acc568c1` ต่อจาก GitHub checkpoint `71c6ab8fa11d4649892f8aac9184cf5d4f27c15d` โดยเทียบ patch และ source hashes ตรงกันทุกชิ้น ขั้นถัดไปส่งต้นไม้ไฟล์ที่รวมครบเข้า **PR #31 เดิม** แล้วรับรอง exact head ใหม่นั้น ไม่ใช้ผล CI ของ `34632d1` แทน

### สิ่งที่แก้และตรวจครบในชุดรวม

- Android/ Desktop outbound peer TCP มี deadline ต่อ endpoint ครอบคลุม response lifetime และ blocked write ตามขอบเขตแต่ละแพลตฟอร์ม ใช้ packet เดิมข้าม fallback และคง authentication/replay protection; Desktop relay มี actual-byte body cap และ bounded accumulator พร้อม cleanup ที่ไม่ค้าง ขอบเขตหลาย addresses/Relay ยังไม่ใช่ global operation deadline
- Receiver แสดง effective snapshot height/rate ตาม capability ที่ประกาศอย่างถูกชนิด เก็บ requested preference ไว้และคืนค่าเมื่อ Host รองรับ การเปลี่ยน target ไม่ส่ง navigation/input หรือเปิด session ใหม่
- Manual Refresh/Sharp ที่ถูก Auto Fit ทำให้เฟรมเก่าจะขอภาพใหม่ด้วย fresh admission โดยคิด bytes ที่รับจริงเพียงครั้งเดียว เคารพการยกเลิกทั้งก่อน admission ระหว่างรับภาพ และช่วงรอ byte debt คำขอเก่าที่รอ Web Lock ไม่กินสิทธิ์ของการกดใหม่
- คำขอภาพใหม่ไม่ถูกลบด้วย ACK ของ input หรือการใช้ quality choice ที่เริ่มก่อนหน้า รอ queued navigation ทั้งหมดจบก่อนรับภาพของหน้าปัจจุบันโดยไม่ส่ง navigation/input ซ้ำ Default hidden suspension และ explicit hidden change-probe policy ยังแยกกันตามเจตนาผู้ใช้

### หลักฐานที่ตรึงแล้ว

- Receiver **107/107**: Chromium 51/51 (receiver 28 + recovery/budget/network เดิม 23), Firefox 28/28, WebKit 28/28; ไม่มี failure/skip/cancellation ใช้ sandbox ใน Chromium ตามเดิม Same-final-harness negative controls บน untouched product `34632d1` ล้มตามคาด 4/4; เก็บ intermediate ownership/navigation failures แยกตาม source
- Independent Host QA **12/12** และ Android reviewer **6/6** ผ่านบน bytes เดียวกัน ครอบคลุม completion boundaries, native Web Locks, cancellation, exact byte accounting และ queued navigation ไม่มี source blocker เหลือก่อนส่ง integrated CI
- Final receiver SHA-256: `unified.js` = `39488118b298c79ada1815860c33abef03980efc79bbe8f96a338f08b8f3232c`, `stream-controls.js` = `3090dc90af759751c2bcaa7c90ab117da50d50da6ff64849ca8ebf541ca2f22c`; regression fixture = `54b78c9df050189fb301797e66a8de142b9ebec66f335181f3809bb9aafa034c`
- Integrated Web build สำเร็จเป็น shell **`73c64f71aba5e421fce75e13`** ครบ **74 ไฟล์** และตรวจ distribution hashes หลัง build คงเดิม ยังต้องตรวจ CI artifact และ HTTPS Preview ของ shell ใหม่นี้
- JVM รวม **101/101** ไม่มี fail/error/skip; final debug APK, instrumentation APK และ lint build สำเร็จ 107.79 วินาที ZIP CRC และ receiver assets ทั้งสามไฟล์ใน APK ตรง source ที่ตรึง App APK 21,229,526 bytes SHA-256 `abc6cec4a9b86e72e332ed59f57f6bb58581bcf930955eb734fbfe062428a588`; test APK 857,659 bytes SHA-256 `cdf700e42adae43a256f6bdaa12248df0fe8bb5b2761321c50b29b6cf5f3b55d` ยังเป็น debug ไม่ใช่ production release หรือ device acceptance
- Desktop peer/relay รวม **22/22** และ independent relay **8/8** ผ่านตาม checkpoint ก่อนหน้า Source hashes หลังรวมตรงกับผลตรวจ ไม่รันทดสอบซ้ำโดยไม่มีความเสี่ยงใหม่
- Independent APK review ยืนยัน package/code/name, v2 debug signature เดียวกัน, ไม่มี fixture CA/config/key ใน plain APK ทั้งคู่ และ lint **0 errors/fatal, 71 warnings, 1 hint** ตรง issue inventory ของ offline build เดิม หลักฐาน Native + Receiver + build ถูกเก็บใน [durable follow-up bundle](docs/evidence/preview-021-followup/README.md) พร้อม raw before/after logs และ SHA inventories ไม่มี APK หรือ signing key ใน bundle

### ทีมและขั้นตอนที่ยังต้องทำ

| ผู้รับผิดชอบจริง | สถานะ/งานถัดไป |
| --- | --- |
| Root | รวมครบและ build แล้ว; เก็บ durable evidence/notes/handoff, ส่ง PR head ใหม่, ตรวจ exact-source CI, merge และ release ตาม pipeline เดิม |
| android_recovery | Independent receiver review ผ่าน; ตรวจ final debug APK/lint และรับ Android CI ใหม่ทั้ง API 35/37, canonical/shards, upgrade/input/source/signature |
| web_streaming | Receiver 107/107 และ milestone commit เสร็จ; จัด durable bundle แล้วรับ Web/Runtime CI, distribution และ browser artifacts ของ head ใหม่ |
| host_security_qa | Independent review ผ่าน; เก็บ original `34632d1` 60-minute artifact เมื่อจบ แล้วตรวจ Desktop/Host/Cloud และ 30/60-minute ของ candidate ใหม่ |

ต้องรัน Preview 30/60 นาทีใหม่เพราะ shared receiver hashes เปลี่ยน พร้อมตรวจกลุ่ม Android, Web, Desktop และ Cloud ของ source ใหม่นี้ ห้ามนำผลอายุงานเก่ามารวมเป็นรอบใหม่ เมื่อครบจึง normal merge #31 ด้วย marker Preview และคง main ไว้จน exact-main/signing/production install-over 11→12/public-download checks ผ่าน ยังไม่มีการเผยแพร่รุ่นใหม่หรือเปลี่ยน production Web pin; Stable/physical Android/iPad/WAN/gameplay acceptance ยังแยกตามเกณฑ์เดิม

## Native follow-up ตรวจครบ · 15 ธันวาคม 2569 เวลา 01:46 น. ไทย

ยังคง publication hold ของ `34632d1` ตามส่วนด้านล่าง Root กำลังรวมงานบน `work/transport-capability-followup`; main และ PR #31 ยังไม่เลื่อน ห้ามใช้ checkpoint ระหว่างพัฒนานี้เป็นหลักฐานว่า Preview พร้อมเผยแพร่

- Android native peer deadline ผ่านชุด JVM รวม **101/101 = Core 52 + App 49** ไม่มี fail/error/skip ใช้เวลา 63.25 วินาที และ Kotlin/build-configuration hashes ไม่เปลี่ยนระหว่างรัน หลักฐาน `docs/evidence/preview-021-followup/android-unit.json` ยังไม่ใช่ final shared-receiver APK หรือ production-signed upgrade
- Desktop relay body cap ต้นฉบับ `5bcf256de0fde39eac387d9b1456dc226d9edc77` รวม local `d1ebc84` แล้ว ผ่านรวม **22/22** ผู้ตรวจที่ไม่ได้เขียนรัน relay **8/8** และตรวจ 65,598 empty/reused-byte fragments เพิ่ม หน่วยความจำ accumulator มีขอบเขตจริง, actual-body cap 4 MiB, cleanup ไม่รอ promise ที่ค้าง, exact-request AEAD คงเดิม Root ตรวจ hash ของ source/test หลังรวมตรงกับชุดที่ทดสอบ
- Capability milestone `56c85e5` รวม local `c75821b` แล้ว การแก้ manual/Sharp Auto Fit อยู่ใน worktree ของ Web agent และยังไม่รวม: รอบแรกผ่าน Chromium 43/43, Firefox 20/20, WebKit 20/20 แต่ independent review พบ newer-manual admission race กับ cancellation ก่อนรับ ticket ต้องแก้ก่อนอนุมัติ อีก control รักษา explicit hidden change probing ซึ่งต่างจาก default hidden suspension
- เก็บ original native negative/positive logs, XML และ receipts พร้อม file digests ที่ [หลักฐาน follow-up](docs/evidence/preview-021-followup/README.md) Android baseline ระบุชัดว่าเป็นการแยก unchanged outbound path มาทดสอบ ไม่ใช่ untouched-commit build; Desktop/Relay ใช้ harness เดียวกับผลก่อนแก้ ผลเก่าที่ล้มยังเก็บตามจริง

ทีมจริงยังมี Root + 3 subagents: `web_streaming` แก้ ownership ของคำขอภาพและทดสอบ, `android_recovery` ตรวจอิสระและเตรียมรับ Android CI ของ head ใหม่, `host_security_qa` ตรวจอิสระและรอ original 60-minute artifact ของ `34632d1`, Root รวมโค้ด/บันทึกหลักฐาน/เตรียม final build และ release pipeline ไม่เพิ่มงานฟีเจอร์ใหม่ก่อนปิด candidate นี้

ขั้นถัดไปคือจบ receiver intent lifecycle โดยรักษา newer Refresh/Sharp, cancellation ก่อน/หลัง admission, Auto Fit retry และ explicit background policy; ตรวจสาม engines/negative controls/source hashes และ independent review แล้วจึงรวม, build APK/Web, push candidate เข้า PR #31 เดิมและตรวจ 30/60-minute evidence ใหม่ตาม source จริง

## Publication hold · 15 ธันวาคม 2569 เวลา 01:31 น. ไทย

**ห้าม Merge หรือเผยแพร่ checkpoint `34632d1` แม้ gate ที่เหลือจะผ่าน** หลังตรวจรอบเดิม พบและจำลองข้อผิดพลาดเพิ่มเติมจาก source จริง: outbound TCP ใช้ idle timeout อย่างเดียว, Desktop relay buffer ข้อมูลโดยไม่มี body cap ที่แท้จริง, ตัวเลือก snapshot ไม่ตรง capability และ manual image หายเมื่อ Auto Fit ทำให้ response กลายเป็นเฟรมเก่า ทั้งหมดกำลังแก้แยก commit โดยเก็บ negative controls

Root ตัดสินใจให้นำการแก้ที่ตรวจอิสระครบแล้วรวมกลับเข้า PR #31 เป็น candidate ถัดไปของ Preview 0.2.1 และตรวจ exact-source qualification ใหม่ก่อนเผยแพร่ ไม่จำเป็นต้องเปลี่ยนเลขรุ่นเพียงเพื่อแบ่งงานระหว่างพัฒนา Main ยังไม่ถูกรวม PR นี้ และ auto-merge ของ #31 เป็น null ตาม API ล่าสุด ไม่มีการยกเลิก timed runs เดิม หลักฐานที่ receiver/source hashes เปลี่ยนใช้แทนรุ่นใหม่ไม่ได้

### Milestone ของ checkpoint เดิมที่เสร็จเพิ่ม

- Android run `49354021413` ตรวจ original archives ครบ 13 ชุด SHA/size/CRC ตรง GitHub: JVM **97/97**; canonical **64 = 56 ผ่าน + 8 deliberate skips**; profile/same-source/published-source upgrade ครบ; isolated lanes ทั้ง 8 equivalent ตาม `android_shards.compare`; API 35 **38 = 36 ผ่าน + 2 unsupported-profile skips** ไม่มี failure/incomplete
- Canonical artifact `16793273280` ผูกกับ exact merge `5b4ed045` และ tree `04b09f03` พร้อม raw runner/XML, WebView/provider, source/suite/input fingerprints และ shared APK/signer/storage-marker evidence ตัวตรวจเดิมทุกชุดผ่าน ผลรวมเก็บใน `android-evidence/ci-49354021413/verification.json` โดยระบุ releaseQualified:false
- New 30-minute artifact `16794592452` SHA-256 `23b77a737faa7296b33deb99504d532e9079660281450beb32fe8d0281d61737` ผ่านตัวตรวจเดิมและการเทียบ counters อิสระ: 8 streams, 61 checkpoints, **1,800,260 ms** ทุก stream มี frames/bytes เพิ่มทุกจุด อัตลักษณ์คงเดิม การกู้คืนไม่สร้าง launch ทดแทน และเหลือ 7 streams หลังหยุดหนึ่งจอ ช่วงวัดจริง 17:57:55.025–18:27:55.291 UTC, decoded FPS 12.22653–12.58703 บน Chromium 158 owned loopback
- รอบ 60 นาทีของ source เดิม `31b286e` จบและตรวจแล้ว 3,600,262 ms / 121 checkpoints; เก็บแยกจาก `34632d1` ส่วนรอบ 60 นาทีของ `34632d1` ยังรอรายงานสุดท้าย
- Native TCP fixes ที่ผ่าน review ถูก push แล้วที่ `701927a6880c274940fbf9e970e852d42b7aa3cf` บน `work/transport-capability-followup` ต้นฉบับ commits/local checkpoints ยังเก็บอยู่ ไม่ force-push หรือเปลี่ยน candidate เก่า
- Capability-only commit `56c85e5` เก็บบน worktree ของ Web agent: Chromium 34/34, Firefox 11/11; WebKit 10/11 พบ manual-refit race จริง ไม่ถือว่าผ่านครบ การจำลองด้วย held image + real viewport resize ยืนยันทั้ง source นี้และ `34632d1`: 1,447-byte response ถูกคิดงบแล้วทิ้งเพราะ epoch เปลี่ยน แต่ไม่มีภาพใหม่หลัง trusted Refresh ต้องแก้โดยคง late-byte accounting และเคารพ intent ใหม่/Freeze/hidden/close/input

ขั้นถัดไป: ตรวจ relay streaming body cap กับ Auto Fit/manual refresh repair โดยเอเจนต์ที่ไม่ได้เขียน, รวมและตรวจ integrated source, อัปเดต release notes ตามจริง, push head ใหม่ของ PR #31, รับรอง candidate ใหม่นั้นก่อนใช้ exact-main release pipeline เดิม ผู้รับช่วงต้องอ่านส่วนนี้ก่อน checkpoint ประวัติด้านล่าง

## Checkpoint งานขนาน · 15 ธันวาคม 2569 เวลา 01:20 น. ไทย

Candidate สำหรับ Preview ใน PR #31 ยังคงเป็น `34632d163cc667b603d08205411579e9e3a92f0e` การแก้ชุดถัดไปอยู่บน `work/transport-capability-followup` โดยเริ่มจาก checkpoint เอกสาร `4d6581bbf0449cf35f101f438b6a2b959983bfef` ไม่ใช่ source ที่ใช้รับรอง Preview รอบนี้ ห้ามนำผลของทั้งสองต้นไม้ไฟล์มาปะปนกัน Main ต้องคงที่ผ่านกระบวนการเผยแพร่เดิม

### หลักฐานเพิ่มของ candidate 34632d1

- API 35 job `151886171740` สำเร็จ; original artifact `16792328631` ขนาด 11,654,678 bytes ผ่าน GitHub SHA-256 และ ZIP CRC ตัวตรวจ `validate_api35_regression` กับ raw runner/XML และ APK bundle binding ผ่าน **38 วิธี = 36 ผ่าน, 0 ล้มเหลว, 2 ข้ามเนื่องจากไม่รองรับ native profile operation** บน WebView 124.0.6367.219
- บั๊ก localization เดิมยืนยันว่าแก้บน API 35 จริง: ปัด 5 ครั้งทั้งหมดจบด้วย actual movement/settlement 965–2612 ms, ขอบเขตแผงคงเดิม, document/WebView และ locale ถูกเก็บ/คืนถูกต้อง Root รับการตรวจอิสระของสองเอเจนต์ต่อภาพและ XML ที่มี Port/พอร์ต แยกเป็น TextView ชัดเจน ไม่มีการขยาย selector หรือตัด assertion
- API 37 primary shards ทั้ง 5 ชุดมี 64 วิธีไม่ซ้ำ = 56 ผ่าน + 8 deliberate skips ถูกต้องตาม source ตัวตรวจ gaming/adaptive และ raw method inventory ผ่าน ทั้ง 3 upgrade lanes ผ่าน phase methods 3/3 ต่อชุด: profile 12 → 13, same-source 12 → 13 และ published-source 11 → 12 ข้อมูล profile/storage/fresh-process/signer ผูกกับ shared inputs ถูกต้อง ทั้งหมดเป็น debug qualification ยังไม่แทน production-signed install-over
- Windows/Linux original artifacts ผ่านการตรวจ source receipts, input pins, component fingerprints, raw 47-test inventories, native/vault/network records, installer launches และ package hashes ซ้ำโดยเอเจนต์อื่น Cloud Host original evidence ผ่าน validator เดิมด้วย
- Canonical Android และ 8-stream 30/60-minute ของ candidate ใหม่ยังต้องตรวจผลสุดท้าย เก็บรอบ `31b286e` และรอบ `1e2e203` แยกไว้; รอบหลังจบสำเร็จแล้วแต่ไม่รับรอง source ใหม่

### การแก้ต่อในสาขาแยก

**Outbound WUT2 response lifetime:** พบ medium availability/resource-retention gap จาก idle-only TCP timeout เมื่อ peer ทยอยส่งข้อมูล ไม่มีหลักฐาน authentication bypass หรือการอ่านข้อมูลลับ Host intake และ HTTPS relay มี absolute bounds เดิมอยู่แล้ว จึงแก้เฉพาะ outbound TCP ในรอบนี้

- Android commit ต้นฉบับ `4fd4a3ed0892c6c0615ac3259246109dfc3bf9fc` (รวมเป็น `9ec2800`): ใช้ Okio 3.6 SocketAsyncTimeout ที่มีอยู่แล้วและ deadline แบบ monotonic เดียว ครอบคลุม request write และ full framed response โดยคง connect 1400 ms, info 3500 ms, other 18000 ms ไว้ ไม่เปลี่ยน address validation, AEAD, inbound handler หรือ packet ที่ส่งระหว่าง fallback
- Android baseline ที่แยก helper โดยไม่เปลี่ยนพฤติกรรมล้มจริงที่ 5.749 s ด้วย TimeoutException; หลังแก้ real-loopback regression 4/4 ผ่าน รวม authenticated fragmentation/request binding, partial-header/body drip, invalid length และ blocked native write ที่ยังไม่ได้เริ่มอ่าน response Socket ถูกปิดจริง ผู้ตรวจอิสระอ่านโค้ด, raw XML และ bytecode ของ Okio แล้วอนุมัติ
- Desktop commit ต้นฉบับ `21b9cbf65145cc932cf1014447de3a1892583889` (รวมเป็น `532a37b`): คง connect 1500 ms และ info 3500 / other 20000 ms เพิ่ม response deadline และ monotonic late-completion guard พร้อมล้าง timers/socket ทุกกรณี คง packet เดียวตลอด fallback ไม่มีการสร้าง input ใหม่
- Desktop exact-harness baseline 2 ผ่าน / 3 ล้มเหลว; หลังแก้รวม peer/transport/recovery **14/14 ผ่าน ไม่มี skip** มี real TCP 20-second command case ซึ่ง Host ทำ key command ครั้งเดียว และ fallback ใช้ packet bytes เดิม ถูกปฏิเสธ replay ตามเดิม Root และเอเจนต์ที่ไม่ได้เขียนตรวจแล้ว
- ขอบเขตทั้งสองแพลตฟอร์มเป็น **ต่อ endpoint** การลองหลาย addresses รวม relay ยังอาจเกินเวลา UI 24 วินาที จึงไม่อ้างว่าเพิ่ม global cancellation/deadline ให้ทั้ง operation แล้ว
- Receiver capability UI: เอเจนต์พบ dropdown 1080p ที่ยังเลือกได้บน Android Host ซึ่งประกาศ maxSnapshot 720 และ legacy fast-snapshot choices ที่ไม่ตรงความสามารถ อยู่ระหว่างแก้ใน worktree แยก โดยรักษา requested preference, แสดง effective target ให้ตรง, ไม่ส่ง quality/navigation/input เพื่อเปลี่ยน snapshot target และไม่เปลี่ยน viewport/session

หลักฐาน follow-up อยู่ใน `android-evidence/peer-deadline/`, `evidence/tcp-lifetime-assessment/`, `evidence/peer-response-deadline/` และ `evidence/receiver-capabilities/` แยกจาก CI candidate เดิม ต้นฉบับ failure/setup logs ยังอยู่ตามจริง เมื่อรวม code ต่อครบแล้วต้องตรวจ CI/version/release scope ของสาขาใหม่ตามขั้นตอน ห้ามเผยแพร่จากผล local เพียงอย่างเดียว

## Checkpoint ระหว่าง qualification · 15 ธันวาคม 2569 เวลา 01:06 น. ไทย

งานยังดำเนินต่อภายใต้ Master Task เดิม ไม่ได้หยุดหรือรอคำสั่งใหม่ เอกสาร checkpoint นี้อยู่บน `work/handoff-20261215` เพื่อเก็บผลล่าสุดโดยไม่เปลี่ยนต้นไม้ไฟล์ของ candidate ที่กำลังทดสอบต่อเนื่อง เมื่อเผยแพร่เสร็จจึงรวมบันทึกส่งต่อเข้ากับ main ตามขั้นตอนปกติ ห้ามใช้ branch เอกสารนี้แทน source ที่ผ่าน qualification

### Source ที่ต้องรักษา

- [PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31): head `34632d163cc667b603d08205411579e9e3a92f0e`, full tree `04b09f03ed763a8c09c56f0b9905fa4b92913de2` บน `feature/smart-streaming-host`
- main ยังเป็น `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e`; synthetic merge ที่ CI ใช้คือ `5b4ed045ee939c770f1b9f18c8e129cc3e868a5c` มี parents เป็น main และ head ข้างต้น และ full tree ตรงกัน
- Web tree `1f694e3d07e57447f7d30a977c3c248bfd29bd7b`; shell `078b2da0a4186bd3494bc3c0`; receiver tree `352053bf6cd16209a0f6b83d3d01f60cdfeb64f6`; Cloud tree `0e7c0860b416fa126fba3debdd519632695c9de2`
- Android 0.2.1 / code 12, Desktop/Cloud 0.2.1, Web 0.3.6 ยังเป็น candidate ไม่มีการเผยแพร่รุ่นใหม่ Main, production Web pin, ล่าสุด v0.2.0 และ PR #29/#30 ยังไม่เปลี่ยน

### ผลรอบใหม่ที่ตรวจแล้ว

- [Web CI 49354021369](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49354021369) และ [Runtime CI 49354021252](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49354021252) สำเร็จบน head นี้ Root ตรวจสถานะจาก API จริง และเอเจนต์อ่าน original artifacts พร้อมเทียบ GitHub digest/ZIP/source/build
- Cloud Play ผ่านสาม engines: ถอดรหัส video จริง 1280 × 720, snapshot 640 × 360, keyboard acknowledgement, stable canvas และ profile/migration checks ไม่อ้างผล WAN หรืออุปกรณ์จริง
- Update Center ผ่าน 8 scenarios ต่อ engine; Local Runtime/recovery ผ่าน 229 assertions ต่อ engine รวม 11 controls, real HTTP `[503, 200]`, manual retry และ zero initial-retry page errors ตัวตรวจเดิมยอมรับ source/frozen distribution receipts Chromium ของสอง sandboxed gates เป็น Google Chrome 158.0.8127.88, Firefox 153.0, WebKit 26.5
- Linux WebKit Library regression รักษาทั้ง button และ Text node พร้อม trusted pointer-down/up/click หนึ่งครั้ง Static Web ผ่านรายงานทั้ง 7 ชุด และ dist 74 ไฟล์ตรงชุดที่ทดสอบในเครื่อง
- Aggregate verifier เดิมผ่าน Web 8 artifact groups และ Runtime 4 groups พร้อม source receipts ทั้งสองชุด ใช้ raw GitHub REST run/attempt/jobs/artifact JSON และ original ZIPs ผ่าน read-only transport adapter โดยไม่เปลี่ยน predicate ของ `verify_run`, `Evidence`, `receipt` หรือ `verify_web` ทั้งสอง receipt ผูกกับ head/merge/tree ข้างต้น, Ubuntu 26 image 20261129.15.1 และ Chrome 158.0.8127.88 ยังต้องตรวจ exact-main หลัง merge ตาม workflow จริง
- Live branch Preview ให้บริการ shell 078 ตรง SHA ครบ 66/66 ไฟล์ รวม 1,862,282 bytes; manifest ก่อนและหลังไม่เปลี่ยน Root ใช้ Cloud Browser กดตรวจอัปเดต/อัปเดตจริง แล้วสลับ Preview 0.3.6 → Stable 0.3.5 → Preview 0.3.6 ได้ รายการบันทึก 1, Main profile, ภาษา English, Theme System และ Auto / Adaptive คงอยู่ตาม UI ที่ตรวจเห็น ไม่อ้างว่าเป็น Safari/iPadOS installed-PWA
- [Android/Desktop/Cloud CI 49354021413](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49354021413): JVM 97/97 ผ่าน (Core 52 + App 45), app/test APK ZIP/digest ถูกต้อง, lint 0 errors / 86 warnings / 2 hints คำเตือนเพิ่มเติมจาก offline run เป็น online dependency/target advisories
- Shared Android input ZIP 108,594,466 bytes ผ่าน GitHub digest และ CRC; variants ทั้ง 5 ผูกกับ exact merge/tree/run/attempt แยก code 12 plain/fixture, disposable-next 13 และ published-source baseline 11 ถูกต้อง ยังไม่ใช่ production-signed upgrade
- Windows และ Linux Desktop ผ่าน 47/47 และ native navigation/recovery, vault/profile, failover, installer launches ทั้งคู่ จุด Windows ที่ล้มในรอบก่อนผ่านในรอบใหม่นี้ Windows qualification installers ยังไม่ได้ลงนามแบบ release
- Cloud Host ผ่าน 28/28, Docker restart และ loopback checks; Cloud Play ผ่าน 84/84 และ smoke 1/2/4/6/8 streams ไม่มี failure/skip ในชุดดังกล่าว

### งานที่กำลังทำและทีมจริง

| ผู้รับผิดชอบจริง | งานปัจจุบัน |
| --- | --- |
| Root | รวมการตรวจ, live Preview, PR metadata, checkpoint, รักษา main และ exact-source release sequence |
| android_recovery | API 35 localization ที่แก้, API 37 canonical/shards, raw inventory และ profile/upgrade evidence ของ run ใหม่ |
| web_streaming | ตรวจ aggregate ผ่านแล้ว; ตรวจบันทึก checkpoint อิสระและ map ข้อกำหนด Smart Streaming กับโค้ดจริงเพื่อจัดงานถัดไป โดยไม่เปลี่ยน candidate |
| host_security_qa | original Windows/Linux/Cloud artifacts, 30/60-minute evidence ของ candidate ใหม่ และเก็บผลรอบเก่าแยก source |

ระบบยังมีเอเจนต์จริง 3 ตัวกับ Root รวม 4 ตัวตามเพดานแพลตฟอร์ม แบ่งหน้าที่ 12 ด้านตามแผนเดิม Source candidate ถูกตรึงไว้ระหว่าง qualification ถ้าพบ failure จริงต้องเก็บ original log และวิเคราะห์ก่อนแก้ ไม่ลด assertion หรือข้าม gate

### ขั้นตอนถัดไปและขอบเขตที่ยังไม่ผ่าน

1. รอและตรวจ Android API 35/37, profile/storage upgrade และ aggregate ของ exact candidate พร้อม raw XML/log, shared inputs และ signer/source identities
2. ตรวจ original 8-stream 30/60-minute reports หลังแต่ละรอบจบ ต้องมีระยะเวลาจริงและ frames/received bytes ก้าวหน้าทุก stream ห้ามเอารอบของ `31b286e` หรือ `1e2e203` มาแทน source นี้
3. เมื่อ gate ครบ ตรวจ main/head/PR/releases ใหม่แล้ว normal merge #31 ด้วย `[publish-preview-v0.2.1] ...` ห้าม merge #30 ก่อนจนทำให้ tested base เปลี่ยน ตรึง main ผ่าน exact-main CI, signing, production install-over 11 → 12, artifact/public-download verification ตาม workflow เดิม
4. ตรวจ tag `v0.2.1-preview`, prerelease=true, make_latest=false ไม่มีการเปลี่ยน production Web pin หรือ Latest เอง Stable ยังต้องมีเกณฑ์ 120 นาทีและ physical/WAN/gameplay acceptance ที่แยกจาก emulator/loopback
5. งานต่อยอดด้าน outbound WUT2 response lifetime อยู่ระหว่างการวิเคราะห์แบบแยก source: idle timeout อาจไม่ครอบคลุม peer ที่ทยอยส่งข้อมูล มี byte cap/AEAD อยู่แล้ว ยังไม่ถือว่าได้แก้หรือมีผลทดสอบครบ ห้ามรวมการเปลี่ยนแปลงใหม่เข้ากับ candidate ที่กำลังรับรองโดยไม่ทดสอบใหม่

หลักฐานชั่วคราวใน workspace รอบนี้: `evidence/ci-34632d/`, `evidence/live-preview-34632d1/`, `evidence/ci-49354021413/` และ `android-evidence/ci-49354021413/` ส่วน original artifacts อยู่ใน run links ข้างต้น PR #31 มีบันทึกสถานะล่าสุด คง failed logs และ negative controls รอบเก่าตามบันทึกด้านล่างทุกชุด

## รับช่วงจาก Master Task · 15 ธันวาคม 2569 เวลา 00:55 น. ไทย

เจ้าของสั่งให้กลับมาพัฒนาต่อและอนุญาตการแก้โค้ด Commit, Push, PR, Merge และ Release ที่ผ่านเกณฑ์แล้ว คำสั่งหยุดในบันทึกเดิมด้านล่างเป็นประวัติ ไม่ใช่สถานะปัจจุบัน การเผยแพร่ยังต้องผ่านข้อกำหนด Preview ก่อน Stable และข้อกำหนดของแพลตฟอร์ม

รับซอร์สปลาย `feature/smart-streaming-host` ที่ `40fba4e0d552fad8ba0ce88678445fbc1070c0cf` โดยตรวจ Git blobs และ tree `918f38cc6aaebf39a8c8b300632b69e29d7a299b` ตรงกับ GitHub ครบ ไม่เริ่มจาก main เก่าหรือทำฟีเจอร์เดิมซ้ำ ตรวจ PR #29/#30, 50 สาขา, Issues, Releases และ Actions ผ่าน GitHub connector ของเจ้าของแล้ว

### ทีมจริงและขอบเขตไฟล์

ระบบรองรับพร้อมกัน 4 ตัวรวมตัวหลัก จึงเรียก Subagents จริง 3 ตัวและหมุนเวียนหน้าที่ทั้ง 12 ด้าน ไม่มีการจำลองจำนวน Agent

| ผู้รับผิดชอบ | หน้าที่ | ขอบเขตรอบนี้ | สถานะ |
| --- | --- | --- | --- |
| Root | สถาปัตยกรรม, ประสานงาน, QA ร่วม, 12 CI/Build/Release/Update | `.github/workflows`, ตัวตรวจหลักฐานใน `scripts`, เอกสารส่งต่อและรวมงาน | รวมการแก้ทั้งหมดบน local `0b7742f`; เตรียมส่ง candidate ถัดไปของ PR #31 |
| android_recovery | 01 Android, 06 หลายแท็บ/จอ, 07 Recovery | Kotlin Host และการทดสอบ Android | ตรวจ canonical/upgrade artifacts ครบ; API35 harness compile ผ่าน; ตรวจ release preflight ก่อน CI ใหม่ |
| web_streaming | 02 Web, 05 Receiver, 08 UI/UX | Web Library, UI regression, Update Center และ Service Worker | shell078 recovery/Update Center ทั้งสาม engines และ Web ชุดเต็มผ่าน; เตรียมติดตาม CI ใหม่ |
| host_security_qa | 03 Host, 04 Network, 09 Security, 10 Resource, 11 QA อิสระ | Cloud Gateway, scheduler, peer transport และ tests | ตรวจ SW/API35/release notes อิสระแล้ว; ติดตามและตรวจหลักฐาน endurance |

### Milestone ที่ตรวจแล้ว

- Gateway ไม่ส่ง clipboard จากคำตอบล้มเหลว ช่อง password/PIN หรือ caret ที่ปกปิดแล้ว รักษา provider รุ่นเดิมที่ copy สำเร็จ Regression ใหม่ 2 รายการล้มเหลวบนโค้ดเดิมและผ่านหลังแก้ ผู้รวมงานตรวจและรันซ้ำผ่าน บันทึกแรกขึ้น GitHub แล้วที่ `0c75a7f581b9b5e3a5cd6084422961d798f681cd`
- Web Library รักษา DOM node ของเกมตาม ID ระหว่าง refresh จึงไม่ทำ click หายกลาง pointer down/up จำลองบั๊กบน build เดิม `f2ac8bd625aa5516bb102e0e` ได้จริง และ regression ผ่านหลังแก้ 202 assertions ครอบคลุม Chromium/Firefox ชุด Web ทั้ง 7 ชุดผ่านบน shell `1cbef0c9d44be8770664f587` ก่อนรวม recovery/budget รอบสุดท้าย ไม่อ้างว่าพิสูจน์ต้นเหตุเดียวกับ Firefox process-reopen failure เดิมทุกครั้ง
- Android close ของ dormant session มี tombstone เหมือนแท็บที่ยังทำงาน จึงไม่สร้างแท็บใหม่ระหว่างรอบบันทึกที่ปิดไปแล้ว แยก owner และ profile ของแท็บข้างเคียง
- Android เก็บ bounded nonce/expiry ledger ใน encrypted checkpoint ก่อนคำสั่งที่เปลี่ยนสถานะ ตรวจเจ้าของซ้ำหลังรอเขียนดิสก์ ป้องกัน replay ของ packet ที่เวลา client นำหน้า และป้องกัน frame เก่ากลายเป็นการเปิด WebView หลัง restart โดยไม่เปลี่ยน WUT2 wire format Legacy checkpoint รอหน้าต่างเวลาอย่างปลอดภัยและรักษา grants/profiles
- ผู้ตรวจสอบอีกสองเอเจนต์ตรวจ replay/close โดยอิสระไม่พบ blocker ผลจริงก่อน capture fix: Core 52 + App 37 = 89 tests ผ่าน ไม่มี skip, Debug APK และ AndroidTest APK สร้างและตรวจ ZIP CRC ได้, lint 0 error/71 warnings นี่ไม่ใช่ signed release หรือ device test
- PixelCopy คืน bitmap ครั้งเดียวหลัง native callback จบ ครอบคลุมการยกเลิกก่อน callback และหลัง callback แต่ก่อน coroutine รับผล รวมถึง registration failure แยก completion Handler จากการปิด renderer ผู้ตรวจอิสระตรวจแล้ว และ deterministic tests 5/5 ผ่าน เก็บผลแรกที่ oracle ของ exception identity ไม่ตรงกับ Kotlin stack-trace recovery ไว้ด้วย
- Snapshot budget คิด bytes ที่มาถึงหลัง lease หมดอายุ/ปิด pane และไม่คืนงบผิดหรือคิดซ้ำ Receiver เปิดคืนเฉพาะ authenticated `recovering` ด้วย host/id/token เดิม ไม่ replay input/navigation และไม่เปิดคืนเพราะ HTTP 503 ทั่วไปหรือ session ended ชุดรวม browser/crypto/budget 19/19 ผ่าน; QA receiver อิสระ 9/9 และ regression 2 ข้อล้มเหลวบน receiver เดิม
- Update Center ถูกเพิ่มใน CI ของ Chromium/Firefox/WebKit พร้อม frozen distribution, source-before/after, engine version, Stable bundle digest และหลักฐาน 8 ขั้น ตัวตรวจอิสระเทียบทุกไฟล์กับ build manifest/CI digest และ worker Stable pin ไม่เชื่อ self-reported hashes เพียงอย่างเดียว Python 68/68 ผ่าน และ actionlint ผ่านทุก workflow ผู้ตรวจอิสระยืนยันว่าบันทึกสถานะสี่ไฟล์ไม่ลด release/artifact/source checks
- บนโค้ดที่รวมแล้ว `ca57b19` build ใหม่เป็น shell `064b674f155de68cebcdf821` Update Center ผ่านทั้ง 3 engines (Chromium 151.0.7922.34, Firefox 153, WebKit 26.5) รายละ 8/8 และตัวตรวจรับหลักฐานจริงแล้ว ชุด Web ทั้ง 7 ผ่านทั้งหมด รวม storage 16 scenarios, PWA สอง engines, hosting 421, browser 130, PWA compatibility 172, local-files 306 และ local-files UI 202 assertions ตรวจ source/dist หลังจบยังตรงกัน New receiver/Update Center tests เปิด sandbox; legacy Web harness คงการตั้งค่าที่รายงานไว้เดิม
- Android hidden metadata (`metadataOnly && suspend`) ตอบจาก saved URL/sequence และ capabilities โดยไม่สร้าง WebView ไม่จับภาพ ไม่เขียนดิสก์ และไม่แต่ง title/image ที่ยังไม่มี Regression บนโค้ดเดิมล้มเหลวตามคาด หลังแก้ host suites 26/26 ผ่านและผู้ตรวจอิสระอนุมัติ Gradle ชุดรวมบน tree `d762d8b752f8772eb5495771e1d46d544bff9fe5` ผ่าน Core 52 + App 45 = **97 tests**, 0 fail/skip, Debug APK/AndroidTest APK และ lint สำเร็จ (0 errors, 71 warnings, 1 hint) ตรวจ ZIP CRC, fixture packaging และ source inventory แล้ว นี่ไม่ใช่ APK ลงนามสำหรับเผยแพร่
- Desktop unit/supervisor 34/34 และ Public gateway 23/23 ผ่าน Desktop Host 9/10 และ Cloud 71/73 ยังมีข้อจำกัดเครื่องนี้: OS network interfaces ตอบ EPERM และ headless getDisplayMedia ไม่รองรับ ไม่ซ่อนผล ไม่ลด sandbox หรือเปลี่ยน egress policy; ต้องตรวจชุดเต็มบน CI

### Candidate แก้ CI ที่รวมและตรวจแล้ว

รวมต้นฉบับ `4fdda57` (Desktop health), `7d4e90a` (Cloud disclosure selectors), `4bb6c0d` (WebKit pressed Text node), `432e683` (API35 scroll observation) และ `6403c7c` (Service Worker recovery) พร้อม workflow ที่ใช้ Chrome ของ runner สำหรับสองขั้นที่เปิด sandbox ในจุดรวม local `0b7742f` Web tree `1f694e3d07e57447f7d30a977c3c248bfd29bd7b` ตรงกับ worktree ของผู้ทดสอบ ไม่แก้ dependencies, version หรือ production pin

- API35: ภาพและ XML ของรอบล้มเหลวยืนยันว่า swipe ย้อนกลับลาก bottom sheet ปิด สถานะหลัง gesture แรกเป็นข้อมูลเก่า แต่ snapshot ก่อน gesture ถัดไปเลื่อนไปแล้ว แก้ตัวทดสอบให้ตรวจ target ซ้ำก่อนทุก action และรอการเปลี่ยน viewport จริงก่อนตัดสินว่าเลื่อนนิ่ง คง deadline 5 วินาที, exact labels, touch/accessibility actions, one-panel assertion และข้อมูลเดิมทุกข้อ เพิ่มเหตุผล settlement ในหลักฐาน ไม่แก้ UI ของผู้ใช้ Instrumentation APK compile/ZIP CRC ผ่าน แฮช `cdf700e42adae43a256f6bdaa12248df0fe8bb5b2761321c50b29b6cf5f3b55d` ยังต้องพิสูจน์ผล API35 ด้วย CI ใหม่
- SW: เมื่อ cache miss ขอเฉพาะ canonical pinned bytes โดยตรวจ SHA ก่อน cache/return, ไม่ตาม redirect, timeout ครอบคลุม response body 10 วินาที, รวมคำขอซ้ำเป็น download เดียวแต่คืน body แยกแต่ละ caller Stable ใช้ bundle ที่ pin และคง CSP ของ direct worker แยกจากหน้าแอป หากเปลี่ยน channel กลางทางจะปฏิเสธคำตอบเก่า ไม่เปลี่ยน preference/ลบ cache/activate เอง Navigation ที่ล้มเหลวคืน inert 503 ของแอปพร้อม CSP ห้าม script และเปิดปุ่ม retry เดิมได้ใน WebKit
- Product shell ที่ตรึงแล้ว `078b2da0a4186bd3494bc3c0`: Local Runtime Lab ผ่าน **229 assertions ต่อ engine × 3** รวม HTTP 503→200 จริง, trusted manual retry, Document/Worker เดิม, การปฏิเสธ modified 200/redirect/wrong-build, concurrent misses, gzip ที่โหลดและ execute จริง, timeout 10 วินาที, offline retry, channel race และ Stable policy recovery อีก 11 controls ไม่ซ่อน raw expected native rejection diagnostics ของ negative tests
- Firefox อาจตรวจอัปเดต `/sw.js` ระหว่าง fixture จึงแยกเฉพาะ GET 200 ที่มี request header `Service-Worker: script` ออกจากรายการดาวน์โหลด asset โดยเก็บ raw row และยืนยัน controlling Worker object เดิม, ไม่มี waiting worker, build เดิมและ ready จริง ไม่กรอง fetch อื่นหรือเปลี่ยนเกณฑ์ initial retry ที่ยังต้องไม่มี page error
- Update Center ผ่าน Chromium/Firefox/WebKit รายละ 8/8, 0 page errors และตัวตรวจอิสระรับ frozen distribution ทั้ง 74 ไฟล์บน shell078 แล้ว **Web ทั้ง 7 ชุดผ่าน**: storage 16 cases, PWA 2 engines, hosting 421, browser 130, PWA compatibility 172, local-files 306, local-files UI 204 พร้อม source/distribution ก่อนและหลังตรงกัน Python 68/68 และ actionlint ผ่าน ผู้ตรวจ Host และ Root ตรวจ diff/หลักฐานอิสระแล้ว
- เพิ่มข้อกำหนด Master Task ล่าสุดใน [แผนทีม](docs/plan/04-autonomous-development.md) และปรับ release notes ให้ตรงกับฟีเจอร์จริง รวมขอบเขต Snapshot response bytes/Direct JSON และ WebRTC ที่ยังไม่อยู่ในงบนี้

### CI ของ checkpoint 31b286e และข้อผิดพลาดต้นทาง

เปิด [PR #31](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/31) จาก `feature/smart-streaming-host` head `31b286ecab3d53f12433b9adcf075d7bba6da20a` / tree `d762d8b752f8772eb5495771e1d46d544bff9fe5` ไปยัง main `f38df59` ใช้หัวข้อ `[qualify-preview-v0.2.1]` ตามเกณฑ์ Preview PR #29/#30 เป็นบรรพบุรุษและยังเก็บไว้ แก้คำอธิบายทั้งสอง PR ให้ชี้ไป #31 โดยไม่ปิดหรือลบงานเดิม

- [Android/Cloud CI 49346227841](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49346227841): Cloud 84/84, Host 28/28, Linux Desktop 45/45 และ smoke 1/2/4/6/8 จอผ่านจริง ไม่มี skip ในชุดดังกล่าว ข้อจำกัด getDisplayMedia/network interface ในเครื่องพัฒนาไม่เกิดใน CI ชุดนี้ **30 นาทีผ่านและตรวจ raw artifact แล้ว**: job `151854897282`, artifact `16791196883`, 8 streams/61 checkpoints, ระยะจริง 1,800,262 ms ภาพและ received bytes เพิ่มทุกจุดตรวจ 37 source hashes ตรงกับ tree d762 ภาพที่ decode ได้เฉลี่ย 12.22–12.56 FPS บน runner loopback นี้ ไม่ใช่คำรับรอง 30/60 FPS หรือเครือข่ายจริง รอบ 60 นาทียังทำงาน ผลนี้ไม่แทน CI ของ candidate ใหม่
- Android CI build สำเร็จ API 37 canonical และ 8 lanes รวมอัปเกรดผ่านแล้ว ตรง inventory 64 methods: 56 pass + 8 deliberate skips, 0 fail/incomplete (7 วิธีทดสอบอัปเกรดแยกขั้น และ 1 opt-in official network smoke) ตรวจ 10 ZIP ต้นฉบับด้วย GitHub digest/CRC และ `validate_evidence`, `verify_bundle`, `verify_inputs`, raw reparse, `android_shards.compare` ของซอร์สเดิมแล้ว `equivalentInventory:true` ตรวจ profile upgrade, same-source 12→13 และ published-source 11→12 พร้อม signer/provider/storage markers ผลนี้ผูกกับ tested merge `c5236876f841e0ae8b321f416d27499311f300b7` / tree d762 ไม่ใช่ผลผ่านของ harness API35 ใหม่ และไม่ใช่ production signed install-over
- API 35 ต้นทางล้มเหลว `LocalizationDeviceTest.persistedEnglishAndThaiRenderTheMenuAndNetworkExplanations`: คาด visible scroll container 1 แต่พบ 0 ผลจริง 38 cases = 35 pass/1 fail/2 skip เก็บ log/ภาพ/XML พร้อมการแก้ synchronization ข้างต้น ไม่เปลี่ยนผลต้นทางเป็นผ่าน
- Windows Desktop ล้มเหลวตอน `first.waitForURL('**/next')` ก่อนขั้น gateway failover พบ health probe `page.evaluate` อาจล้มเหลวเมื่อ context เปลี่ยนระหว่างนำทางและสั่งปิดหน้าที่ยังดีอยู่ แก้เป็น `waitForFunction` ที่ข้าม navigation ได้และคืน handle โดยคง watchdog 8 วินาทีเดิม Regression ใช้ navigation กับ renderer ที่ pause จริง: เดิม 1 fail/1 pass หลังแก้ 2 pass/0 skip ต้นฉบับ `4fdda57`, รวม local `f7fe56a` รอ Windows CI ยืนยัน ไม่อ้างว่าพิสูจน์เหตุการณ์ CI ทุกครั้งแล้ว
- [Web CI 49346227873](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49346227873): Cloud Play selector `#cloud-play summary` ตรงสององค์ประกอบหลังเพิ่ม Relay จึงแก้เป็น direct child เก้าจุดในสี่ไฟล์ (`7d4e90a`) โดยไม่ลด assertion ทั้งสาม engines ผ่านหลังแก้ Chromium Update Center ถูก AppArmor ปฏิเสธ bundled headless_shell จึงให้เฉพาะขั้นนี้ใช้ `/usr/bin/google-chrome` ของ runner ที่ทดสอบ sandbox สำเร็จแล้ว (`7f7c3e9`) คง `chromiumSandbox:true` และบันทึกรุ่น binary
- WebKit pointer regression พบว่าการแทน Text node ด้วย `textContent` ระหว่างกดทำให้ native click หาย แม้เก็บ button เดิมแล้ว แก้เปลี่ยน `nodeValue` ของ label เดิมพร้อมยืนยัน Text-node identity (`4bb6c0d`) โค้ดเดิมล้มเหลวจริง หลังแก้ทดสอบ WebKit 102 assertions และ trusted pointer/click ครบ ชุด Web ทั้ง 7 ผ่านบน shell `32173ed983d5ecc2a8a13fc7` รวม Local Files UI 204, Update Center 3 engines × 8 steps พร้อมตรวจ distribution ทั้ง 74 ไฟล์ตรงกัน ผลนี้จะต้องผูกกับ build ใหม่อีกครั้งเมื่อ SW repair เสร็จ
- Owned Runtime WebKit ต้นทางพบอีกบั๊ก: หลังลบเฉพาะ Lab HTML จาก cache การตอบ `Response.error()` ทำให้ iframe ไม่มี load ที่ใช้แสดง retry และ origin 503 ที่ fixture เตรียมไว้ไม่ได้ถูกขอเลย แก้และตรวจใน candidate shell078 ข้างต้นแล้ว เก็บผลล้มเหลว shell064/321 ไว้ ไม่ใช้ผล shell321 เป็นผลหลังแก้ SW
- [Runtime prototype CI 49346227918](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49346227918) ผ่าน contracts ทั้งสาม engines และ WASI
- ตรวจ [HTTPS Preview จริง](https://feature-smart-streaming-host.wut-browser-web.pages.dev/) ของ shell064 ครบ 66/66 assets ตรง bytes/manifest และใช้ Cloud Browser สลับ 0.3.6 → Stable 0.3.5 → 0.3.6 จริง รายการที่บันทึก โปรไฟล์ และค่าตั้งที่มองเห็นคงอยู่ ไม่ใช่ผล iPad/Safari หรือ PWA ติดตั้งบนเครื่องจริง Local full-Chrome Host launch ยังคง EPERM ที่ process_singleton socket; เก็บ raw failure ไม่ปิด sandbox เพื่อให้ stream ผ่าน

### งานที่ยังต้องทำก่อนรวม/เผยแพร่

จุดรวมในเครื่องคือ branch `work/autonomous-20261214` ต่อจาก checkpoint GitHub `31b286e` (ก่อนหน้านั้น `0c75a7f` และ `d28edc3`) รวมต้นฉบับงานที่ตรวจแล้ว: Web `b07b390`/`637bd91`, Android `c1928a2`/`1fd1bda`/`5f9fb60`/`7de9d96`, Host `95a97a0`/`ab81b01`, QA `12a4c2d` และ CI verifier/impact ของ root รอบแก้ CI มี local `7f7c3e9`, `f7fe56a`, `7f93540`, `54b9100`, `717cbc2`, `38bf4ac`, `0b7742f` รวมและตรวจการแก้ทั้งหมดแล้ว ขั้นถัดไปส่ง checkpoint เข้า PR #31 เดิมและตรวจ CI ของหัวใหม่ โดยรักษาซอร์สคงที่ เว้นแต่มี failure จริง SHA ของการบันทึกผ่าน connector อาจต่างจาก local แต่ต้องเทียบ Git tree ตรงกันก่อนขยับสาขา ตรวจ remote `feature/smart-streaming-host` และคำอธิบาย PR #31 เพื่อดู head/run ล่าสุด อย่า cherry-pick งานเดิมซ้ำ

แก้ failure จริงข้างต้นให้ครบ ตรวจร่วมกันและส่งขึ้น PR #31 เดิมเป็น candidate เดียว เก็บ logs/receipts ของรอบเดิม ไม่สร้าง PR ซ้ำ หลังส่งแล้วให้รักษาซอร์ส candidate คงที่จนจบหรือพบข้อผิดพลาดจริง ไม่ merge #30 ก่อน เพราะจะเปลี่ยนฐานที่ CI ของ feature ตรวจ ไม่ปิด/ลบ #29/#30 หรือยกเลิก endurance ที่ยังทำงาน

PR #30 ที่ `1e2e203` แยกจาก feature: run `49328541180` ผ่าน 30 และ 60 นาทีแล้ว ล่าสุด 23 jobs สำเร็จ, 120 นาทียังทำงานและ aggregate ยังไม่จบ ผลเหล่านี้ไม่รับรองโค้ด feature ที่เพิ่มใหม่ main ยัง `f38df59` และ Stable ยัง v0.2.0 / Web 0.3.5 ต้องผ่าน CI ของ Preview ชุดรวม, exact-main, signing certificate, install-over APK 0.2.0 code 11 และตรวจไฟล์ดาวน์โหลดก่อนรายงาน Release

ยังขาดเครื่อง Android/iPad จริงและ VPS ใหม่ที่ได้รับอนุญาตสำหรับ physical-device/public-network/gameplay acceptance ไม่ใช้ VPS ที่เลิกแล้ว ไม่เช่าเครื่อง ไม่เปลี่ยน Stable pin และไม่รับรองผลที่ยังไม่ได้รัน ขั้นถัดไปคือรวม commits ที่ผ่านการทดสอบ ตรวจทั้งชุด ส่ง GitHub CI และอัปเดตส่วนนี้ด้วย commit/PR/run ที่เกิดขึ้นจริง

## บันทึกจุดส่งต่อเดิม · 14 ธันวาคม 2569

**หยุดพัฒนาตามคำสั่งเจ้าของ เก็บงานไว้บน [feature/smart-streaming-host](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/smart-streaming-host)** เริ่มอ่านที่นี่เมื่อเจ้าของสั่งให้ทำต่อ ห้ามเริ่มจาก main เพียงอย่างเดียว โค้ดล่าสุดก่อนเอกสารนี้คือ [f402b08](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f402b08dc25e9c5882f659419a94687acf9b58ed) มี Git tree `9f5b584624c5345b4f7cb6a7bafa24bb785d995e` ปลายสาขาหลังจากนั้นเพิ่มเอกสารส่งต่อ ไม่มีการ Merge เปลี่ยน Production หรือลบสาขา

**ความคืบหน้าประมาณ 48%** ตามเกณฑ์ 10 จาก 21 ขั้น เวลาตรวจ 16:37–16:41 UTC หรือ 23:37–23:41 น. ไทย ผล CI ด้านล่างเป็นภาพขณะส่งงาน ไม่ใช่ผลรับรองรุ่นใหม่

- [แผนทั้งหมด](docs/MASTER_PLAN.md) ครอบคลุมคำสั่งเดิมให้พัฒนาแอปทุกแพลตฟอร์ม เชื่อมต่อให้ครบ แก้บั๊ก ออกรุ่นใหม่ และทยอยบันทึก GitHub พร้อมรายงานสถานะ
- อ่านคำสั่งเต็มทั้งสามชุด [Browser, Release และ GitHub](docs/plan/01-browser-release.md) · [Smart Streaming และ Universal Host พร้อมเกณฑ์ทั้ง 14 ข้อ](docs/plan/02-streaming-host.md) · [Android Always-On และ Auto Recovery](docs/plan/03-android-recovery.md)
- [ทะเบียน 50 สาขา สถานะ CI รายงานทดสอบ และไฟล์ที่เปลี่ยนทุกช่วง](docs/plan/CHECKPOINT_2026-12-14.md) · [บันทึกการทำงานและทดสอบก่อนหน้า](HANDOFF.md) · [สถานะโครงการ](PROJECT_STATUS.md) · [Roadmap](ROADMAP.md) · [กฎของ repo](AGENTS.md)
- [Release Pipeline](docs/RELEASE_PIPELINE.md) · [การใช้ผลเดิม](docs/CI_REUSE.md) · [คำสั่ง CI เดิมของเจ้าของ](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3) · [Wut Keyboard](docs/KEYBOARD_OVERLAY.md)

**บล็อกการ Merge ของ feature** ชุด Web เต็มที่เริ่มก่อนคำสั่งหยุดจบด้วยข้อผิดพลาดบน Firefox ใน local-files-ui ที่บรรทัด 217 ห้ามอ้างว่าชุดทั้งหมดผ่าน ไม่มีการแก้หรือรันทดสอบรอบใหม่หลังคำสั่งหยุด

## รุ่นและปลายสาขา

| รายการ | ข้อมูลที่ยืนยันได้ | สถานะและข้อควรระวัง |
| --- | --- | --- |
| [Stable v0.2.0](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.2.0) | Android 0.2.0 versionCode 11, Desktop และ Cloud 0.2.0, [Web Production 0.3.5](https://wut-browser-web.pages.dev/) | Release ล่าสุดที่ตรวจพบ มาจาก fb8f893 มี 19 assets รวม SHA256SUMS ข้อมูล Production อยู่ใน web/production-web.json |
| [main](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/main) | `f38df59e7a7575b39edee96cdb0f5d03ae1b7c5e` | ยังไม่รวม #29 หรือ #30 เก็บ pin เว็บเดิม |
| [#29](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/29) · [fix/web-direct-recovery](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/fix/web-direct-recovery) | `39685fd0ac70f20f2dd24cc11a1c4ada738bb8ae` · Web 0.3.6 Fit 4 | Draft เปิดอยู่ [Web Preview เดิม](https://fix-web-direct-recovery.wut-browser-web.pages.dev/) ต้องรักษาไว้ Web และ Runtime ผ่าน Android ถูกยกเลิก |
| [#30](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/30) · [release/connections-021](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/release/connections-021) | `1e2e20384d0cf37c08bb3623ec726ef0bee02436` · Android 0.2.1 versionCode 12, Desktop และ Cloud 0.2.1, Web 0.3.6 | เปิดอยู่ ฐาน main สถานะ MERGEABLE และ UNSTABLE ณ เวลาตรวจ รอผลรอบยาว หัวข้อ PR ยังกำหนด qualify-cloud ห้ามตีความว่าพร้อมปล่อย Stable |
| [feature/smart-streaming-host](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/feature/smart-streaming-host) | `f402b08dc25e9c5882f659419a94687acf9b58ed` · เลขรุ่นเหมือน #30 มีโค้ดเพิ่ม 43 ไฟล์ก่อนเอกสารนี้ | สาขาที่ต้องทำต่อ ยังไม่เปิด PR แยก Workflows ทดสอบเต็มของ #30 ไม่ได้ตรวจงานเพิ่มนี้ |
| [Web Preview ที่ผูกกับ f402b08](https://ba524316.wut-browser-web.pages.dev/) | GitHub Check ของ Cloudflare Pages รายงาน deploy สำเร็จ [ลิงก์ประจำสาขา](https://feature-smart-streaming-host.wut-browser-web.pages.dev/) | มี Update Center ในซอร์ส ทดสอบการสลับในเครื่องแล้ว ยังไม่ได้เทียบไฟล์ออนไลน์ทุกรายการของ f402b08 หรือทดลองบน iPad จริง |
| รุ่นถัดไป | เป้าหมาย v0.2.1-preview ก่อน v0.2.1 Stable | ยังไม่ออก GitHub Preview ที่ลงนาม ยังไม่ได้โปรโมตเว็บจริง เลขรุ่นในซอร์สไม่ยืนยันการเผยแพร่ |

ตรวจด้วย git merge-base แล้วว่า main → #29 → #30 → สาขา feature เป็นงานต่อเนื่องกัน แก้คำอธิบาย #29 และ #30 พร้อมตรวจหัวสาขาและสถานะ Draft เดิมแล้ว จึงไม่ต้องสร้าง PR ซ้ำ ไม่ต้อง cherry-pick #29 ทับงานเดิม และยังไม่ควรปิดหรือลบสาขา

## วิธีคิดเปอร์เซ็นต์

แบ่ง 7 หมวดน้ำหนักเท่ากัน หมวดละ 3 ขั้น ได้แก่ เริ่มมีโค้ดหรือผลงานที่ตรวจได้ ผ่านการทดสอบเบื้องต้นของหมวด และผ่านเกณฑ์รับงานทั้งหมด ตัวเลขสะท้อนขั้นที่มีหลักฐาน ไม่ได้ประมาณชั่วโมงที่เหลือ งานย่อยภายในแต่ละหมวดยังมีความยากต่างกัน

| หมวด | ขั้น | ความคืบหน้า | ทำแล้ว | เกณฑ์ที่ยังขาด |
| --- | ---: | ---: | --- | --- |
| Hotfix และการเชื่อมต่อเดิม | 2/3 | 67% | แก้ ZXing และ Windows เปลี่ยนคุณภาพระหว่าง Auto Fit กับ failover, QR, WUT1/WUT2, API 35/37 | รอผลครบและตรวจหลักฐานตาม SHA |
| Smart Streaming | 2/3 | 67% | แบ่งงบ Snapshot, แยกโฟกัสภาพกับคำสั่ง, โหมดตามเวลา/เปลี่ยนภาพ/สั่งเอง/พัก, preset, profile, เพดานข้อมูล, probe และ Auto Fit | ทดสอบทุกความเร็ว ทุกจำนวนจอ หลาย Host ความเที่ยงตรง และความสามารถที่ยังขาด |
| Update Center | 2/3 | 67% | แพ็ก Stable ที่ตรวจแฮช ใช้ SW เดียว แยกแคช สลับไปกลับด้วยการยืนยัน ตรวจ schema ทดสอบสาม engine | ตรวจบน deployment จริง อัปเกรดข้ามรุ่น PWA และ iPad รวมถึงกรณีพื้นที่ไม่พอ |
| Universal Host รวม Android Always-On | 2/3 | 67% | Dashboard, จอเสมือน, บริการเบื้องหลัง, การกู้สิทธิ์และแท็บ, Relay แบบเลือกเอง, Desktop และ Linux ที่มีอยู่ | ยังไม่ผ่าน Android จริงกับ Web, Windows Native เพิ่มเติมและ Linux installer ครบชุด ดูรายการด้านล่าง |
| Preview | 2/3 | 67% | มี Web Preview ผ่านการตรวจไฟล์ออนไลน์ของ 15739ba และการทดสอบในเครื่องของ f402b08 | APK และชุดเผยแพร่ Preview ที่ลงนามยัง 0% ต้องผ่าน qualification และติดตั้งทับ |
| อุปกรณ์และเครือข่ายจริง | 0/3 | 0% | มีแผนทดสอบและผลจำลองแยกไว้ | ยังไม่มีโทรศัพท์ iPad และ VPS ใหม่ที่เจ้าของอนุญาตสำหรับงานนี้ |
| Stable รุ่นใหม่และจัดสาขาขั้นสุดท้าย | 0/3 | 0% | บันทึกสถานะและความสัมพันธ์สาขาไว้แล้ว | ยังไม่เริ่มเผยแพร่ Stable และลบสาขา ต้องตรวจ WutOS, Tags, Releases, Deployment ครบก่อน |

## จุดแก้ไขและผลกระทบ

| Commit หรือช่วง | ไฟล์หลักและสิ่งที่เปลี่ยน |
| --- | --- |
| #29 ถึง [1e2e203](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1e2e203) | settings.gradle.kts เพิ่มแหล่ง Maven ที่จำกัด dependency ของ ZXing คงระบบ QR ไว้ แก้ลำดับปรับความละเอียดหลัง Auto Fit ในตัวรับภาพ ปรับ desktop/test/network-smoke.mjs ให้ตรวจการเปลี่ยนถี่ระหว่างเชื่อมต่อคืน แก้การกู้สิทธิ์ Android และ Desktop ตรวจ build.gradle.kts และ release controls ประกอบ |
| [dbd753d](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/dbd753d) | docs/MASTER_PLAN.md, docs/plan และ ROADMAP.md รวมแผนเดิมกับแผนใหม่ |
| [b01a456](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/b01a456) และ [1ee5a61](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/1ee5a61) | app/src/main/assets/cloud/stream-budget.js, stream-controls.js, unified.js/html/css, CloudTabReceiver.kt, web/scripts/network.mjs, cloud/public/protocol.mjs, desktop/host/browser.mjs และ HostSessions.kt ทำงานร่วมกันบน Web, Desktop และ Android |
| [d42261b](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/d42261b) | AndroidManifest.xml, CloudHostService.kt, HostRecovery.kt, SessionStore.kt, HostSessions.kt, HostedWebView.kt, PeerWire.kt, PrivateHost.kt, CloudHostSwitch.kt และ unit tests เพิ่มการกู้คืนแบบเจ้าของควบคุม การแจ้งเตือน ปุ่มหยุด และภาพย่อ |
| [15739ba](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/15739ba) | direct-client.js, direct-worker.js, cloud/public/relay.mjs, cloud/public/test/direct-e2e.mjs, desktop/host/test/peer.test.mjs, web/src/main.ts, i18n.ts และ direct-diagnostics.ts รองรับ Web WUT2 ผ่าน HTTPS/WSS ที่อนุญาต ดู [วิธีเชื่อม](docs/WEB_PEER.md) |
| [c3178b9](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/c3178b9) | DirectHosts.kt แชร์นโยบาย DNS สาธารณะ, PrivateHost.kt และ Dashboard รับ Relay ที่เจ้าของยืนยัน บันทึกข้อจำกัดก่อน disconnect/revoke ป้องกันสิทธิ์เก่ากลับมาหลัง process หาย |
| [f402b08](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/f402b08) | web/public/sw-source.js, update-center.js, web/scripts/build-shell.mjs, pack-stable.py และ web/tests/update-center.mjs เก็บงานล่าสุดทั้งหมด แยก Stable/Preview ภายใน Origin เดียว ไฟล์ ZIP เดิมยืนยันด้วย SHA-256 แล้ว เพิ่มทางกลับใน HTML ของ Stable ภายในแพ็ก โดยไม่เปลี่ยนสคริปต์แอปเก่าและไม่แก้ Production |

## หลักฐานทดสอบล่าสุด

- [รอบ #30 บน 1e2e203](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49328541180) ผ่าน 22 จาก 25 งานที่ต้องใช้ หรือ 88% ที่ 16:37:55 UTC ผ่าน build, Desktop สองระบบ, Cloud Host, smoke 1/2/4/6/8 จอ, เครื่องจำลอง API 35 และ 37 และ 8 สตรีม 30 นาที จบ 16:29:24 UTC รอบ 60 และ 120 นาทีเริ่มพร้อมกัน 15:58:32 UTC ยังรันอยู่ รอ verify-complete-evidence ไม่นับ retire ที่ข้ามตามเงื่อนไข
- [Web CI ของ #30](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49328541090) ผ่าน 9 งาน [Web Runtime](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49328541107) ผ่าน 5 งาน [รอบก่อนหน้า 27cf277](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49327230670) มีปัญหา ZXing และ Windows อย่าปะปนผล
- สาขา feature ผ่าน Core 52/52 และ Android JVM 27/27 ที่ c3178b9 รวม 79 รายการ สร้าง Debug APK และ AndroidTest APK พร้อม lintDebug สำเร็จ ยังไม่ได้ทดสอบชุดเพิ่มนี้บนโทรศัพท์หรือยืนยันติดตั้งทับด้วยลายเซ็นจริง
- Smart Streaming ผ่าน scheduler 5/5, ชุด Node Desktop รวม Host และ Supervisor 43/43 โดยใช้ Electron 45.7.0 กับ sandbox ของ Chromium และ Cloud public 23/23 HTTPS/WSS บน loopback ผ่าน UI จับคู่ Web กับ Desktop Host, คำตอบแรกหาย, reload, ขอภาพ, probe, ปิดและลืมเครื่อง ทดสอบสองโปรไฟล์และการปรับภาพ 64/128/512 kbps เฉพาะการหน่วงส่วนข้อมูลภาพ
- ที่ 15739ba ตรวจไฟล์จาก [Preview เดิมของ feature](https://0c8a7292.wut-browser-web.pages.dev) ตรง 63/63 รวมทั้งตรวจ manifest แยก build 92260c0d2e0ecdb4f4ed33b1 ส่วน f402b08 สร้างในเครื่องได้ build f2ac8bd625aa5516bb102e0e ผ่านชุด Update Center ใน Chromium, Firefox และ WebKit ทั้งสลับรุ่นออนไลน์และออฟไลน์ ตรวจไฟล์เสีย ฐานข้อมูลใหม่กว่า ป้องกันสลับเมื่อเปิดหน้าต่างอื่นหรือเกม รักษาประวัติ ค่าตั้ง และอ่านสิทธิ์จำลองที่เข้ารหัสได้อีกครั้งเมื่อกลับ Preview
- ผลสุดท้ายของ `npm --prefix web test` บนโค้ด f402b08 เป็น **FAILED** ผ่าน 6 จาก 7 ชุด ได้แก่ storage, pwa-lifecycle, hosting (421 assertions), browser (130), pwa-compat (172) และ local-files (306) ชุด local-files-ui ผ่าน Chromium 92 assertions ส่วน Firefox ทำถึง 79 assertions แล้วล้มเหลวในขั้น actual browser-process reopen and stopped-origin offline file download ด้วย `Error: Timed out: selected exact game` ที่ web/tests/local-files-ui.mjs ตำแหน่ง 39:220 → 42:110 → 217:198 รุ่น Firefox ในเครื่อง 153.0 สาเหตุยังไม่ยืนยัน รอบก่อนเคยผ่านจึงต้องแยกปัญหาจังหวะเวลาออกจาก regression ผลนี้คนละชุดกับ Update Center สาม engine และ CI ของ #30

## บั๊กที่เจอและข้อควรระวังสำหรับคนรับงาน

1. เคย resolve com.google.zxing:core:3.5.3 ไม่ได้ และ Windows ไม่กลับมาที่ 480p หลังเปลี่ยน Gateway ขณะปรับ Auto Fit แก้ทั้งสองจุดแล้วบน #30 ห้ามเอา QR ออก ลด assertion หรือเพิ่ม timeout เป็นทางแก้หลัก
2. Chromium อาจส่ง HTTP ซ้ำเมื่อ socket ปิดก่อน headers มาถึง Host ต้องปฏิเสธรหัสเดิมที่ถูกใช้ไปแล้ว ชุดทดสอบแยกกรณีรับ headers แต่คำตอบหายกับกรณี replay ออกจากกัน ตรวจการกู้ grant ด้วย info ใหม่ ห้ามเล่นเกมเองหรือส่ง input เดิมซ้ำ
3. WUT2 จาก Web ต้องใช้ Relay ที่เจ้าของอนุมัติแยกจาก QR และต้องรองรับ seeded grant ตรวจ Origin และ Host ID ตาม allowlist ไม่มี Relay สาธารณะเปิดให้เอง แอปยังใช้ Direct ได้เมื่อมีเส้นทาง TCP ส่วน WUT1 ใช้ Linux Direct สิทธิ์ผูกกับ Origin อย่าคัดลอก key, QR, grant, cookie หรือข้อความที่พิมพ์ลง log
4. Android ต้องรองรับโปรไฟล์ WebView และ proxy การกู้เก็บ activation, profile, session, URL และลำดับควบคุมในข้อมูลที่ป้องกันด้วย Keystore โปรไฟล์ที่อนุญาตต้องไม่ถูกลบทิ้งเมื่อเริ่มใหม่ การกู้หลัง process ตายอาจโหลดหน้าใหม่และไม่สามารถคืนหน่วยความจำเกมได้ ตรวจกรณีสิทธิ์ถูกเพิกถอนขณะบันทึก การเริ่มหลังเปิดเครื่องต้อง opt-in หยุดทันทีเมื่อเจ้าของสั่งหยุด Force Stop หรือเพิกถอนสิทธิ์ ห้ามเปิด Activity มารบกวน
5. งบปัจจุบันวัดข้อมูลภาพ Snapshot ที่ชั้นแอป อาจเกินชั่วคราวได้หนึ่งเฟรม ยังไม่ได้รับรองปริมาณรวม TLS, headers, เสียง, WebRTC หรือระดับเครือข่าย ห้ามแสดงความละเอียด FPS และ codec ที่ Host ไม่ประกาศ ยังขาดผลหลาย Host, Delta/tiles/region, เสียง และการทดสอบโหมดความละเอียดสูงจริง
6. Update Center ต้องใช้ HTTPS หรือ localhost ที่รองรับ Service Worker และ IndexedDB หากตรวจความเข้ากันไม่ได้ให้คงรุ่นเดิมไว้ การ build ในเครื่องต้องส่ง WUT_STABLE_ARCHIVE จึงจะมีตัวเลือก Stable ส่วน GitHub Actions และ Pages ใช้แพ็กตาม digest ที่ pin อัตโนมัติ อย่าเปลี่ยน web/production-web.json เพื่อทดลอง ทดสอบการเปลี่ยนชุด SW ข้าม deployment แคชหาย และ schema ก่อนอนุมัติจริง ตรวจชื่อเวอร์ชันใน web/tests/update-center.mjs เมื่อ bump รุ่น
7. Linux Direct ยัง pin ที่ e1dfdc1 ใน web/public/direct-host.json แยกจากงาน feature ต้องตรวจ bootstrap.sh SHA-256, architecture และ image digest ก่อนเปลี่ยน pin ตรวจ bind mounts ของ compose.prebuilt.yaml ให้ตรงซอร์สและทดสอบ rollback โดยเก็บ volume เดิม ห้ามใช้ IP เก่าที่เลิกเช่า ห้ามสร้างเครื่องเสียเงินหรือเปิด Public Relay เอง
8. เคยได้ HTTP 403 จาก Wolvesville และ TikTok บน VPS ทั้งผ่าน Host และ Chrome ตรง ยังไม่มีผลจาก Android หรือ Windows จริง ห้ามหลบระบบยืนยันตัวตนหรือสรุปว่าหายแล้ว ต้องรักษา Local, Cloud, โปรไฟล์เดิม, Wut Keyboard และตัวเลือกแป้นพิมพ์ระบบ

## วิธีรับงานและตรวจซ้ำเมื่อได้รับคำสั่งให้ทำต่อ

เริ่มจาก clone ใหม่หรือ checkout ปลาย remote ที่ตรวจแล้ว ถ้ามีงานค้างในเครื่องเดิมให้เก็บไว้ก่อน สาขา local ชื่อเดียวกันอาจยังอยู่ที่ SHA ของการเตรียม commit ให้ยึด origin เป็นหลัก ตรวจ tree และผลจริงจาก GitHub ทุกครั้ง

```bash
git clone --branch feature/smart-streaming-host https://github.com/thanawutmalirum29-creator/Wut-Browser.git
cd Wut-Browser
git fetch origin --tags
git status --short --branch
git log -5 --oneline
git merge-base --is-ancestor 39685fd 1e2e203
git merge-base --is-ancestor 1e2e203 HEAD
git diff --name-status f402b08 HEAD
gh pr list --state open
gh pr checks 30
gh run view 49328541180
gh run list --branch main --limit 10
gh release list --limit 5
```

รอบนี้ git push ด้วยบัญชี CLI คนละบัญชีเคยได้ 403 จึงบันทึกผ่าน GitHub connector ที่เข้าถึง repo เจ้าของ แล้ว fetch และเปรียบเทียบ Git tree ทุกครั้ง ห้ามเก็บ token ในไฟล์ ห้าม force push การเปลี่ยน SHA ของ commit ที่มี tree ตรงกันไม่ใช่งานที่หาย

คำสั่งทดสอบหลักสำหรับรอบถัดไป ใช้ JDK 21, Android SDK ตาม Gradle, Node 24 ตาม CI, Python 3, sandbox ของ Chromium และ Electron ตาม lockfile ติดตั้งเฉพาะ dependency ที่ยังไม่มี เลือก WUT_CHROMIUM ตามเครื่อง ตามลำดับเดียวกับ workflow ของ repo

```bash
bash gradlew :core:test :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug
npm --prefix web ci
npm --prefix desktop ci
npm --prefix cloud/public ci --ignore-scripts
npm --prefix cloud ci --ignore-scripts
(cd web && npx playwright install chromium firefox webkit)
export WUT_CHROMIUM="$(cd web && node -p 'require("playwright").chromium.executablePath()')"
archive_dir="$(mktemp -d)"
gh release download v0.2.0 --pattern 'wut-web-0.3.5-static.zip' --dir "$archive_dir"
export WUT_STABLE_ARCHIVE="$archive_dir/wut-web-0.3.5-static.zip"
npm --prefix web run build
npm --prefix desktop run sync
node --test cloud/test/stream-budget.test.mjs
npm --prefix cloud/public test
node --test --test-concurrency=1 desktop/test/*.test.cjs desktop/host/test/*.test.mjs desktop/supervisor/test/*.test.cjs desktop/supervisor/test/gateway.integration.cjs
node cloud/public/test/direct-e2e.mjs
(cd web && node tests/update-center.mjs chromium,firefox,webkit)
npm --prefix web test
python3 -m unittest discover -s scripts -p 'test_*.py'
```

## ลำดับงานค้าง

1. **ตรวจหลักฐานก่อนขยับสาขา** อ่าน AGENTS.md และแผนเต็ม เปิด Actions ของ #30 ตรวจ 60/120 นาทีและ verify-complete-evidence แยกจากรอบเก่า ตรวจ PR ที่ทับกัน release ที่กำลังทำงาน เวอร์ชันและหัว main หากพบปัญหาให้วิเคราะห์ job และไฟล์จริงก่อนรันซ้ำ ห้ามนำผลคนละ tree มานับแทนกัน
2. **ตรวจข้อผิดพลาด Firefox ก่อน** ใช้ build และ archive เดียวกับด้านล่าง รัน `npm --prefix web run test:local-files-ui` เก็บ web/test-results/local-files-ui/report.json ตรวจการคืนค่า game ที่เลือกหลังเปิด process ใหม่, สถานะ offline, Cache และ IndexedDB เทียบ c3178b9 กับ f402b08 อย่าลด assertion หรือแค่เพิ่ม timeout เมื่อแก้แล้วให้รัน Web เต็มซ้ำ เช็กไฟล์และ manifest ของ Preview f402b08 จาก HTTPS เทียบ SHA-256 กับ build ที่ตรวจแล้ว ตรวจการอัปเกรด SW จากรุ่นก่อนและย้อนกลับใน Origin เดิมบน PWA จริง ตรวจ UI เกมไม่เลื่อนเมื่อเปิดเมนู คีย์บอร์ดไทย/อังกฤษ คัดลอกและวาง การสัมผัส การหมุนจอ และกรณีที่ข้อมูลเคยเสีย วางการทดสอบ Update Center เข้า CI หลังตรวจ dependency ของแต่ละ runner
3. **ยืนยัน Android Host ร่วมกับ Web และ Smart Streaming** ต่อจาก AndroidHostDeviceTest.kt ตรวจหลายจอเสมือนแยกโปรไฟล์ คราวละแท็บ ทั้ง LAN และ Relay ส่วนตัว ตรวจหลุดเน็ต สลับ Wi-Fi/มือถือ ล็อกจอ เปิดแอปอื่น renderer crash, process death, reboot หลัง unlock, ปิด opt-in, Stop จาก notification, Force Stop, ถอนสิทธิ์ระหว่าง offline ตรวจ Wake Lock, battery, thermal, ลดโหลดภาพย่อ และไม่ทำคำสั่งซ้ำ เก็บผลเครื่องจำลองกับเครื่องจริงคนละชุด
4. **วัดหลายจอและหลาย Host** ทำ traffic shaping ที่ 4/8/16/32/64/128/256/512/1000 kbps กับ 1/2/4/6/8 จอและเพิ่มตามทรัพยากร เก็บ throughput จริง FPS อายุภาพ input latency, CPU, RAM, swap และความร้อน ตรวจสลับโฟกัสอัตโนมัติและล็อกโฟกัส การพิมพ์ไม่ผิดจอ การหยุดภาพจอซ่อน การรักษา Session, caps, codec, audio, negotiation และ Host รุ่นเก่า เทียบเกณฑ์ทุกข้อในแผน
5. **งานติดตั้งและ Native Host ที่ยังไม่ได้ทำครบ** เพิ่มหน้าเลือก Android APK, Windows EXE กับ PowerShell ตรวจ SHA-256 และ Linux Terminal ตรวจ Windows 10/11 และ Server 2022/2025, engine ที่ติดตั้งจริง, หน้าต่างที่อนุญาต, headless, startup, lock/RDP และ Native Linux desktop รักษา Docker รุ่นเดิม ทดสอบรุ่นใหม่และเก่า เพิ่ม wut logs และ help ที่ชัดเจนโดยไม่เผยข้อมูลลับ ดู cloud/bootstrap.sh, cloud/deploy/wut และ cloud/deploy/prepare-direct.sh
6. **Preview ก่อน Stable** รักษา #29 และ #30 จนยืนยันสายงาน ตรวจการรวมงาน feature กับ hotfix โดยไม่ทำ PR ซ้ำ ใช้แผนตาม docs/RELEASE_PIPELINE.md และช่องทาง Preview ให้ตรงกับ commit ที่จะเผยแพร่ ตรวจ Android upgrade จาก APK 0.2.0 versionCode 11 โดยไม่ล้างข้อมูล ตรวจ certificate เดิม Windows/Linux packages และ 8 สตรีม 30/60 นาทีของรุ่นที่จะออก ตรวจทุก artifact และแท็ก v0.2.1-preview ก่อนรายงาน อย่าตั้ง Latest หรือเปลี่ยน Production
7. **ทดสอบจริงก่อนรับงาน** รอเครื่องใหม่ที่เจ้าของอนุญาตสำหรับ VPS, iPad และ Android จริง ทดสอบการเข้าเกมโดยผู้ใช้เอง ตรวจการเข้าถึงเว็บตามจริง เมื่อครบเกณฑ์ทั้งหมดรวม 30/60/120 นาทีของ Stable จึงทำ release ตามกระบวนการ ตรวจไฟล์ที่เผยแพร่ เว็บไซต์ Production และ WutOS ที่รับเฉพาะ signed stable APK
8. **จัด GitHub ขั้นสุดท้าย** ตรวจ diff, commits ที่ยังไม่ได้รวม, cherry-pick, workflow และ deployment ทีละสาขาตามทะเบียนที่แนบ คง Tags และ Releases ลบเฉพาะเมื่อยืนยันไม่มีงานหายและถึงขั้นตอนที่เจ้าของกำหนด เป้าหมายระยะสุดท้ายคือเหลือ main ถาวร ทุกช่วงลงมือครั้งถัดไปให้ปรับ HANDOFF.md กับ AI_HANDOFF.md และบันทึกขึ้น GitHub บ่อย ๆ

**สถานะหยุด** เจ้าของสั่งให้ใช้รอบนี้เพื่อบันทึกและส่งต่อเท่านั้น ไม่มีคำสั่งให้เริ่มขั้นถัดไปในรอบเดียวกัน
