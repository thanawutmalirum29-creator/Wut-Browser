# Verified merge evidence

During a hosted image rollout, Android and Cloud producers compare ImageVersion to the evidence job before checkout. A mismatch fails that producer immediately. Re-run failed jobs in the same run to retry the affected workloads. The verifier still requires a successful matching-image step and the exact source, attempt and artifact hashes for each producer.


## Android checks during development

Open a draft PR from this repository to `main` to run the smoke checks in parallel. Each draft commit builds the APKs once and starts the following groups on fresh emulators. Runner capacity limits how many start together.

| Android | Groups | Maximum concurrent emulators |
| --- | --- | --- |
| API 35 | controls, display, languages, profiles | 4 |
| API 37 | browser-cloud, isolation, localization, network-profiles, controls, profile-upgrade, published-source-migration, same-source-upgrade | 6 |

Open a device job's instrumentation log for the count completed, percentage of cases, passes, skips and failures. The percentage describes the current test group. Emulator setup and upgrades take additional time. After all groups finish, `verify-development-evidence` checks source coverage, device metadata, APKs and raw reports. Its `draft-verification-*` artifact has `releaseEvidence` set to false.

Mark the PR ready for review to start the continuous API 35 and API 37 jobs on the same commit. The existing `[qualify-shards] ` title prefix also runs the eight isolated API 37 jobs for comparison at this stage. Pushes to main, manual runs, forks and endurance channels retain their regular verification rules. Only full verification produces `ci-verification-*`.

## Channel policy since 0.2.0

For Stable 0.4.0 (Android code 16) the owner approved the five short Cloud measurements at 1, 2, 4, 6 and 8 streams. This release records `cloudEndurance=not_run`. Android review and signed upgrade tests are still required. Explicit Cloud qualification requests continue to run the full durations.

Under the default policy, Preview requires independent continuous 30 and 60 minute samples. Stable requires 30, 60 and 120 minutes. Smoke alone cannot authorize publication. A fully validated Preview PR can supply the shorter measurements to a matching Stable merge. The planner schedules just the missing 120 minutes. The release verifier checks both runs and every raw sample again. See [release instructions](RELEASE_PIPELINE.md) for title markers, retry scope, and the public web pin.

The first job in Android/Cloud, Web and Web runtime CI writes a source receipt for the current attempt. PRs run the applicable suites. Dispatch always requests fresh work. The normal path filters keep Web, extensions and prototype checks scoped to their inputs.

On a main push the verifier resolves the merged PR by the exact merge commit. The Actions API identifies a PR run by its head SHA, while checkout tests a synthetic merge. The verifier checks both repositories, event, workflow, latest attempt, completion before merge, jobs, PR number, both synthetic parents and the **complete** Git tree via GitHub's Git API. It compares runner image, architecture, Chrome, SDK versions for Android, and the pinned workflow, action, dependency, configuration and harness files in the tree. The receipt alone cannot skip tests.

Artifacts are fetched by immutable ID, checked against GitHub's SHA-256, and unpacked into fresh directories. Android rechecks both emulator lanes, unit XML, migration, profile and Cloud measurements with the original tested SHA. Web checks every engine's provenance and report files. An unavailable API, unknown environment, changed tree, wrong attempt, expired evidence or failed job falls back to normal tests. See the evidence job summary and source artifact for the decision. Partial reruns may require a full rerun to produce one coherent attempt.

The main CI run remains the release trigger. The release environment and reviewed version/channel marker remain mandatory. Release revalidates the source run and waits for affected Web checks before signing. It runs release lint, signing, the production installation over the pinned baseline, package checks and digest verification. No PR binary is promoted to a production APK. Release fails closed if evidence changes after CI.

Run offline controls with `python3 -m unittest discover -s scripts -p 'test_*.py'` and lint the workflows with actionlint. A first live reuse requires a PR with the new receipts. Historical runs without receipts cannot qualify.

## Update Center qualification for Web 0.3.6

The existing Chromium, Firefox and WebKit owned-runtime jobs also run the real Stable/Preview channel switch. Each job builds the pinned released ZIP into the candidate, verifies its SHA-256, and records the exact browser, source hashes before and after testing, frozen distribution, shell and Stable bundle. The test checks sibling-window rejection, a corrupt package, an online switch to Stable, three switches with the origin stopped, retained history/preferences/encrypted fixture access, a newer storage schema and an active game.

The merge and release verifier requires the successful workflow step and every named scenario, then independently hashes the preserved snapshot and matches its service worker and manifest against the job's build checks. Wrong engines, missing results, changed source, changed bytes, extra assets or incomplete attempts fail closed. Console output and an older successful Web job without this report cannot substitute for the new gate. These desktop engine results do not certify a physical iPad, Android device or public network.

## PR scheduling in 0.1.8

Read `source.json` in each source artifact. Schema 2 identifies the operating system, runner image and architecture, available tools, component inputs and each required suite. Git object IDs include lockfiles, build configuration, source, tests and workflow revisions. The planner combines the dependency graph for Gradle, Vite, Docker and Desktop packaging with cross-component imports read from tracked source. Unknown root inputs invalidate all groups. The Android APK and test APK stay together for API 35, API 37 and the optional eight-way comparison. Windows and Linux plan separately. The Cloud stream matrix and Cloud Host now make independent decisions. Direct Host, keyboard, shared receiver, network and rendering dependencies feed their consumers.

| Decision | Meaning |
| --- | --- |
| Run | Inputs changed, evidence failed validation or the bounded wait ended. Run that group. |
| Not Affected | The dependency fingerprint matches. This alone cannot satisfy a check. |
| Await Existing | An earlier run of this PR is testing matching content. Wait only toward smaller run IDs, with backoff and a deadline. |
| Reuse | Bind the original successful jobs to the base and synthetic merge, environment, test inventory and verified artifact digests. Recheck the raw files at aggregation. |
| Cancel Superseded | Every group of an older run has changed. Only a separate job may request cancellation after rechecking the current PR and both runs. |

The planner checks recent previous heads and ongoing work within the last 30 PR runs. It refuses to fall back past a failed match. Waits are bounded at 7–30 minutes depending on the group. API errors or uncertain inputs require fresh tests. A completed first PR attempt with an unrelated failed job can still supply a successful group. The complete jobs list must show every required job succeeded on the same SHA and attempt, and all failures must belong to other known groups. A failed aggregate, a cancelled run or an unverified job cannot supply results. The original raw files and digests are still required. PR evidence can be incremental. A production release still requires a complete tested tree, fresh main packages and the protected signed upgrade check.

The explicit status files `AI_HANDOFF.md`, `HANDOFF.md`, `PROJECT_STATUS.md` and `PROJECT_STATE.md` are documentation inputs, like README. Updating a checkpoint alone does not invalidate unchanged product fingerprints. Every receipt, required successful job and artifact check still applies. Unknown root files, `AGENTS.md`, verifier code and release notes continue to invalidate the affected qualification; a filename resembling a handoff is not automatically excluded.

GitHub cancels whole runs. A mixed run with any potentially reusable group stays alive. Cancellation is limited to first attempts in the same repository, PR, branch and CI workflow. The guard checks ancestry and the live head again and never checks out code or executes artifacts. Main pushes, tags, manual runs, unknown jobs, active endurance runs, deployments, signing and publication are outside this policy. Losing permission to cancel leaves the earlier work intact.

## Wut 0.1.7

The Windows and Linux matrix runs alongside Android, Cloud and Web. Each Desktop runner resolves its own decision in `source-windows-<attempt>` or `source-linux-<attempt>`. A matching Android result cannot skip Desktop. Each decision binds the full Git tree, reviewed workflow and build inputs, runner OS, architecture, image, Node, npm, Java and actual host browser. A changed input, absent receipt, missing step, stale attempt, expired artifact or failed API lookup runs the affected tests again. Offline controls exercise both decisions on both platforms.

The verifier reads the underlying Node JUnit files, Electron launch records, vault restoration, network smoke and two installer launches for each platform. Windows runs the NSIS installer, uninstaller and portable build on a disposable hosted runner. Linux launches extracted AppImage and Debian payloads, without making a system-wide installation claim. Linux uses an ephemeral keyring for a real reopen. The Cloud job covers the public Gateway, private recovery permissions, impaired network, local TURN relay and Docker restart. Web Chromium includes mixed Local and Cloud tabs. The Web release archive must match the independently tested static tree byte for byte.

## Packaging and approval

Only a reviewed main build can supply release binaries. On a merge marked for publication, a successfully reused suite still needs fresh main packages, installer launches and the Docker restart check. PR artifacts never supply the bytes to sign. The main job exports the tested host image with `docker save`. Check its `SHA256SUMS` before using `docker load --input wut-cloud-host-0.2.1.docker.tar.gz`. No registry push or paid resource creation is involved.

The existing version/channel marker and protected `release` environment still apply. The gate checks the exact main SHA, trigger attempt, absence of an existing tag or draft, all required runs, the production Android 0.2.0 baseline and upgrade. Java signs the four installer hashes in `desktop-update.json` using the pinned release certificate. The shipped updater rechecks this signature and the actual bytes after key cleanup. This application-level signature does not provide Windows Authenticode or repository signing for Linux.

The release gate requires a Web CI push on the same main commit. Update `docs/RELEASE_NOTES.md` in the release change so both workflows run. The release draft stays unpublished until its complete asset inventory, sizes and GitHub SHA-256 digests match local output. Existing or interrupted drafts block another publication attempt and require owner review.

## Live reuse check

After an approved PR merge, compare the main receipts and summary against the PR run ID, attempt, tested synthetic merge SHA, full tree and artifact IDs/digests. Review each OS decision separately. A `pipeline` result tests the verifier only. A `test` result explains why fresh work was needed. Only `reuse` identifies a successful reuse. The offline controls do not establish live post-merge behavior.

### PR #16 in production CI

On 13 December 2026 the PR checkout `e03f8d896ced2f56ba7494c920c0389892b90fd2` and main `d48543a1e46101a5065b086f54f8a929c8ffbd0a` had the same tree `e66cc7b86b571019067dfec47651d346d3f62d16`. All six attempt-1 source ZIPs matched their GitHub SHA-256. Each receipt selected `pipeline` and the product jobs were skipped. A matching tree alone cannot authorize product reuse.

| Workflow | PR run / artifact | Main run / artifact |
| --- | --- | --- |
| Android and Cloud | 49106016242 / 16672424172 | 49109248348 / 16674530880 |
| Web | 49106016241 / 16672562486 | 49109248312 / 16674161705 |
| Web runtime | 49106016326 / 16672063933 | 49109248307 / 16674391599 |

The verifier needs read access to the pull requests associated with the main commit. PR revisions retain compatible earlier work under the policy above. Main, manual and protected release runs are kept separate. Verification requires every app and core unit test in the reviewed source, including Kotlin backtick names.

## Publishing after a partial retry

A Windows-only retry can leave the current Linux and container packages in the preceding attempt of the same main run. Resolve each job by its most recent occurrence, require a complete jobs list and a successful result for that occurrence, and read the receipt, launch checks and package from the same attempt. The current main run must be successful. A failed or skipped newer job blocks fallback. The PR can supply verified tests only. All published packages still come from the exact main SHA and the protected workflow repeats the signature, upgrade and public asset checks.

### Selective retries that copy job rows

A retry can assign a new job ID to a previously successful execution without producing a new archive. The CI and Web verifier checks that it finished before the retry started and matches the preceding successful job's timestamps, runner ID, runner name and complete step list. It verifies prior attempt identity and the original artifact's workflow, SHA and digest. A newly executed job must have its own evidence. A failure, skipped job, altered copy or conflicting newer archive stops validation. See `test_packaging_attempts.py` for the mixed API 35 retry in [run 49225554999](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49225554999).
