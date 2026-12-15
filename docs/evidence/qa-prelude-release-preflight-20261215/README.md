# Independent QA: API35 observation and release preflight

The frozen `434f871` candidate remains unqualified. These records preserve independent review of the original four-method diagnostic, the narrowly scoped test correction, and read-only release preflight. They are not a replacement for fresh native qualification.

## Original native diagnostic

Run `49424709129`, artifact `16827525712`, SHA-256 `718d7a693d7e418096eb1e469fc1e9af78483c4460be29476b747feb4fb64dd7`, tested `179de6bf4990681929c065c2fc6a37a06c85723f` / tree `9fd6efd6a03a008aad73505407d38ec576242513`. Independent validation checked every original ZIP/TAR member, all 17 recorded source/generated hashes, the exact original start/completion order (positions 2, 29, 30, 31), and four actual passes without skips. The real initial store had three profiles and three tabs, plus two pending retirement journals; no profile state was fabricated.

The exact owned Go-to-tab action was absent from the native lookup at elapsed time 258993 ms, but present in its own card in the existing hierarchy observation 80 ms later. The retained screenshot visibly shows the owned action. The helper nevertheless scrolled away before returning to find it. This establishes an observation-to-gesture race; it does not distinguish ordinary recomposition from persistent observer-cache staleness, and it does not prove the cause of the original full-suite dismissal. A clipped label in another snapshot is not used as an ownership proof.

Thirty diagnostic screenshots added 127–251 ms each (median 138 ms, total 4492 ms). The screenshot after the third upward search gesture added 142 ms before a successful lookup. This timing perturbation and the omitted full-suite startup/cache/rendering load remain explicit limits. The original 434 API35 failure and historical 48af success remain separate evidence.

## Reviewed source correction

Commit `3bbd577010829da467b57835592da68b6be4f31a` adds exactly two lines to the original ProfileLocalization test: reacquire the same target after observing the newer panel and before constructing or delivering a swipe. Removing those two lines reproduces the 434 file byte for byte. All selectors, ownership rules, native predicates, physical actions, bounds, deadlines, inventories, runtime files and qualification gates remain unchanged. Test SHA-256: `d1ad29c9a71f858419ad6841ac131c0b365a51d348982dba7765fb89475c38eb`. This is source approval; fresh combined CI is required.

## Read-only release preflight

The live API observation found no `v0.2.1` or `v0.2.1-preview` tag and no matching release among the 12 returned releases. Stable Latest remains v0.2.0 (release 481178775). Main remained `f38df59`; public branch metadata reported protection disabled and no required status contexts, and the visible ruleset list was empty. The detailed branch-protection request returned 403 because of integration scope; no bypass was attempted. The tracked release workflow still requires its release environment and existing evidence/signing/native-upgrade/public-download verification. No tag, release, workflow or protection setting was changed. These are observations at preflight time and must not be treated as future permission or qualification.

## Current handoff

The reviewed peer cleanup assertions and two-line profile lookup correction were combined in new frozen head `8e4a54b947ee63d32b8259fc19135c77eb197c6e`, tree `d6bcaded77a253b497ef6c8922e10b3913d3cb4d`. Fresh main workflow: `49426996803`; Web: `49426996777`; Runtime: `49426996765`. The PR uses `[qualify-shards]`; QA must verify the actual planner selects smoke with an empty endurance-minute list. Development 30/60-minute endurance remains deferred to final frozen-source release qualification. The original cancelled/failed candidate results remain retained.

No native run was repeated locally for these reviews. Source and evidence details are in the adjacent JSON receipts. Original image/report records are retained separately under the Android diagnostic evidence directories.
