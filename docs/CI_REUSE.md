# Verified merge evidence

The first job in Android/Cloud, Web and Web runtime CI writes a source receipt for the current attempt. PRs run the applicable suites. A change confined to the enumerated pipeline files runs verifier controls and cannot issue product evidence. Dispatch always requests fresh work. The normal path filters keep Web, extensions and prototype checks scoped to their inputs.

On a main push the verifier resolves the merged PR by the exact merge commit. The Actions API identifies a PR run by its head SHA, while checkout tests a synthetic merge. The verifier checks both repositories, event, workflow, latest attempt, completion before merge, jobs, PR number, both synthetic parents and the **complete** Git tree via GitHub's Git API. It compares runner image, architecture, Chrome, SDK versions for Android, and the pinned workflow, action, dependency, configuration and harness files in the tree. The receipt alone cannot skip tests.

Artifacts are fetched by immutable ID, checked against GitHub's SHA-256, and unpacked into fresh directories. Android rechecks both emulator lanes, unit XML, migration, profile and Cloud measurements with the original tested SHA. Web checks every engine's provenance and report files. An unavailable API, unknown environment, changed tree, wrong attempt, expired evidence or failed job falls back to normal tests. See the evidence job summary and source artifact for the decision. Partial reruns may require a full rerun to produce one coherent attempt.

The main CI run remains the release trigger. The release environment and reviewed version/channel marker remain mandatory. Release revalidates the source run and waits for affected Web checks before signing. It runs release lint, signing, the production installation over the pinned baseline, package checks and digest verification. No PR binary is promoted to a production APK. Release fails closed if evidence changes after CI.

Run offline controls with `python3 -m unittest discover -s scripts -p test_merge_evidence.py` and lint the workflows with actionlint. A first live reuse requires a PR with the new receipts. Historical runs without receipts cannot qualify.

## Wut 0.1.7

The Windows and Linux matrix runs alongside Android, Cloud and Web. Each Desktop runner resolves its own decision in `source-windows-<attempt>` or `source-linux-<attempt>`. A matching Android result cannot skip Desktop. Each decision binds the full Git tree, reviewed workflow and build inputs, runner OS, architecture, image, Node, npm, Java and actual host browser. A changed input, absent receipt, missing step, stale attempt, expired artifact or failed API lookup runs the affected tests again. Offline controls exercise both decisions on both platforms.

The verifier reads the underlying Node JUnit files, Electron launch records, vault restoration, network smoke and two installer launches for each platform. Windows runs the NSIS installer, uninstaller and portable build on a disposable hosted runner. Linux launches extracted AppImage and Debian payloads, without making a system-wide installation claim. Linux uses an ephemeral keyring for a real reopen. The Cloud job covers the public Gateway, private recovery permissions, impaired network, local TURN relay and Docker restart. Web Chromium includes mixed Local and Cloud tabs. The Web release archive must match the independently tested static tree byte for byte.

## Packaging and approval

Only a reviewed main build can supply release binaries. On a merge marked for publication, a successfully reused suite still needs fresh main packages, installer launches and the Docker restart check. PR artifacts never supply the bytes to sign. The main job exports the tested host image with `docker save`. Check its `SHA256SUMS` before using `docker load --input wut-cloud-host-0.1.7.docker.tar.gz`. No registry push or paid resource creation is involved.

The existing version/channel marker and protected `release` environment still apply. The gate checks the exact main SHA, trigger attempt, absence of an existing tag or draft, all required runs, the production Android 0.1.6 baseline and upgrade. Java signs the four installer hashes in `desktop-update.json` using the pinned release certificate. The shipped updater rechecks this signature and the actual bytes after key cleanup. This application-level signature does not provide Windows Authenticode or repository signing for Linux.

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

The verifier needs read access to the pull requests associated with the main commit. A newer PR revision supersedes the previous revision's runs. Main, manual and protected release runs are kept separate. Verification requires every app and core unit test in the reviewed source, including Kotlin backtick names.
