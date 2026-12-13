# Verified merge evidence

The first job in Android/Cloud, Web and Web runtime CI writes a source receipt for the current attempt. PRs run the applicable suites. A change confined to the enumerated pipeline files runs verifier controls and cannot issue product evidence. Dispatch always requests fresh work. The normal path filters keep Web, extensions and prototype checks scoped to their inputs.

On a main push the verifier resolves the merged PR by the exact merge commit. The Actions API identifies a PR run by its head SHA, while checkout tests a synthetic merge. The verifier checks both repositories, event, workflow, latest attempt, completion before merge, jobs, PR number, both synthetic parents and the **complete** Git tree via GitHub's Git API. It compares runner image, architecture, Chrome, SDK versions for Android, and the pinned workflow, action, dependency, configuration and harness files in the tree. The receipt alone cannot skip tests.

Artifacts are fetched by immutable ID, checked against GitHub's SHA-256, and unpacked into fresh directories. Android rechecks both emulator lanes, unit XML, migration, profile and Cloud measurements with the original tested SHA. Web checks every engine's provenance and report files. An unavailable API, unknown environment, changed tree, wrong attempt, expired evidence or failed job falls back to normal tests. See the evidence job summary and source artifact for the decision. Partial reruns may require a full rerun to produce one coherent attempt.

The main CI run remains the release trigger. The release environment and reviewed version/channel marker remain mandatory. Release revalidates the source run and waits for affected Web checks before signing. It runs release lint, signing, the production installation over the pinned baseline, package checks and digest verification. No PR binary is promoted to a production APK. Release fails closed if evidence changes after CI.

Run offline controls with `python3 -m unittest discover -s scripts -p test_merge_evidence.py` and lint the workflows with actionlint. A first live reuse requires a PR with the new receipts. Historical runs without receipts cannot qualify.
