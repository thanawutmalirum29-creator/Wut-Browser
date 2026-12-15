# Web and Runtime evidence for candidate 434f871

This checkpoint preserves original GitHub artifacts for PR #31 head
`434f871de9c3c6f54036ac0fe4221cbccac7a4a2`, tested merge
`36ee0920b6d81bb4ca52d61db6fde5af58c5597f`, tree
`27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe`.

## Results at this checkpoint

- [Runtime prototype CI 49418134289](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49418134289): all four required jobs passed. All five original ZIP digests, producer identities, exact source markers, subtrees, Node version, and lockfile checks pass the candidate's unchanged `scripts/merge_evidence.py` gate. The receipt is [runtime-validation/verification.json](runtime-validation/verification.json).
- Additional independent inspection checked 17 distinct outcome reports, their 2,106 reported assertions, 20 harness hashes, 193 report source hashes, and six explicit screenshot hashes. The assertion total includes source-integrity checks. `packages.txt` repeats the package report counter and is excluded. Actual reported browser versions are Chromium 151.0.7922.34, Firefox 153.0, and Linux WebKit 26.5. See [runtime-independent-review.json](runtime-independent-review.json).
- [Web CI 49418134377](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49418134377): seven of eight required jobs passed when recorded. `static-web` was still installing its test engines. Eight available ZIP digests are verified; all three Update Center distributions passed the existing detailed validator, including its eight required steps per engine and retained snapshot integrity. [The partial receipt](web-seven-jobs-artifact-check.json) is explicitly **not** a complete Web qualification.

The Runtime reports contain expected operational states such as cancelled workers,
rejected promises, and the required rejection of altered package bytes. These are
different from test outcome statuses: all report and browser-engine outcome rows
passed. This is bounded owned WASI, Worker, package and IndexedDB prototype proof.
It does not establish physical Safari/iPad behavior, third-party gameplay, continuous
endurance, release publication, or the complete product's readiness.

## Provenance and reproduction

`archives/original-<artifact-id>.zip` contains the unmodified connector-downloaded
bytes. `raw/` retains GitHub run, attempt/job, PR, and artifact metadata. Artifact
names contain the actual tested merge SHA; GitHub producer metadata binds them to
the PR head. Both are checked rather than treated as interchangeable identifiers.

[verify-cached-web-evidence.py](verify-cached-web-evidence.py) imports the unchanged
candidate validator from an immutable checkout of `36ee092`. Only transport is
adapted: recorded GitHub API JSON supplies GET results and retained original ZIPs
supply `gh api .../zip` bytes. Its producer selection, digest checks, archive safety,
source checks, and report validators remain intact. It executes no product tests.
Supply `runtime` (or `web` once complete), that checkout via `--repo`, this directory
via `--evidence`, and a fresh output directory via `--output`.

The source checkout, metadata and receipts remain tied to this frozen candidate.
Later documentation or test corrections do not silently relabel this evidence.
Stable releases and the production Web pin remain unchanged.
