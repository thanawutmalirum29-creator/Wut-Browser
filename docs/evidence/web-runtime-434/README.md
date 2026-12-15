# Web and Runtime evidence for candidate 434f871

This checkpoint preserves original GitHub artifacts for PR #31 head
`434f871de9c3c6f54036ac0fe4221cbccac7a4a2`, tested merge
`36ee0920b6d81bb4ca52d61db6fde5af58c5597f`, tree
`27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe`.

## Results at this checkpoint

- [Runtime prototype CI 49418134289](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49418134289): all four required jobs passed. All five original ZIP digests, producer identities, exact source markers, subtrees, Node version, and lockfile checks pass the candidate's unchanged `scripts/merge_evidence.py` gate. The receipt is [runtime-validation/verification.json](runtime-validation/verification.json).
- Additional independent inspection checked 17 distinct outcome reports, their 2,106 reported assertions, 20 harness hashes, 193 report source hashes, and six explicit screenshot hashes. The assertion total includes source-integrity checks. `packages.txt` repeats the package report counter and is excluded. Actual reported browser versions are Chromium 151.0.7922.34, Firefox 153.0, and Linux WebKit 26.5. See [runtime-independent-review.json](runtime-independent-review.json).
- [Web CI 49418134377](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49418134377): seven of eight required jobs passed; `static-web` was cancelled at its existing 20-minute job budget. All nine original Web ZIP digests and producer identities are verified. All three Update Center distributions passed the existing detailed validator, including its eight required steps per engine and retained snapshot integrity. The unchanged complete Web gate rejects this cancelled run; [its failed receipt](web-validation/verification.json) is retained. [The earlier partial receipt](web-seven-jobs-artifact-check.json) remains a historical snapshot.

## Static Web setup timeout

The [original static job log](raw/original-static-web-job-152111214792.log) records
17 minutes 35 seconds in engine installation. APT fetched 68.4 MB from the runner's
Ubuntu mirror in 17 minutes 7 seconds, averaging 66.7 kB/s. The actual Playwright
browser downloads then took about 14 seconds. The product test step ran for
2 minutes 25 seconds before cancellation. This evidence does not identify an
assertion failure, and it does not qualify the incomplete static test suite.

The partial static artifact reports browser, hosting, compatibility, lifecycle and
storage checks passed; local-files remained `running` with Firefox incomplete,
and later checks did not finish. Its exact source, Node version, generated worker
and 63 shell-manifest assets were verified. The three completed Update Center
distributions contain the same generated build and assets. Full timings, artifact
bindings and partial-report statuses are preserved in
[web-cancellation-independent-review.json](web-cancellation-independent-review.json).

This isolated mirror slowdown does not justify changing CI timeouts, commands or
acceptance criteria. The next corrected source needs a fresh short Web run under
the existing impact rules. This old cancelled run is not rerun or relabelled as a
pass; final source qualification still requires every applicable gate.

The Runtime reports contain expected operational states such as cancelled workers,
rejected promises, and the required rejection of altered package bytes. These are
different from test outcome statuses: all report and browser-engine outcome rows
passed. This is bounded owned WASI, Worker, package and IndexedDB prototype proof.
It does not establish physical Safari/iPad behavior, third-party gameplay, continuous
endurance, release publication, or the complete product's readiness.

## Provenance and reproduction

`archives/original-<artifact-id>.zip` contains the unmodified connector-downloaded
bytes: nine Web originals and five Runtime originals. `raw/` retains GitHub run,
attempt/job, PR, and artifact metadata. Artifact
names contain the actual tested merge SHA; GitHub producer metadata binds them to
the PR head. Both are checked rather than treated as interchangeable identifiers.

[verify-cached-web-evidence.py](verify-cached-web-evidence.py) imports the unchanged
candidate validator from an immutable checkout of `36ee092`. Only transport is
adapted: recorded GitHub API JSON supplies GET results and retained original ZIPs
supply `gh api .../zip` bytes. Its producer selection, digest checks, archive safety,
source checks, and report validators remain intact. It executes no product tests.
Supply `runtime` or `web`, that checkout via `--repo`, this directory
via `--evidence`, and a fresh output directory via `--output`.
Runtime passes; Web correctly rejects the recorded cancelled run.

The source checkout, metadata and receipts remain tied to this frozen candidate.
Later documentation or test corrections do not silently relabel this evidence.
Stable releases and the production Web pin remain unchanged.
