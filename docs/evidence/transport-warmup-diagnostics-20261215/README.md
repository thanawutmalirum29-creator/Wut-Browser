# Transport warmup Document observation and guard

This is a test-harness follow-up on `work/transport-warmup-diagnostics-20261215`.
It does not alter the shipped receiver, byte pacer, candidate PR #31, CI gates,
versions, or production pins. The source baseline is
`2e888eaf790e4cf5f1718e22f1abe3fd8860897d`.

## Original failures remain failures

The original 45-case matrix exited 1 with **42 measured cases and 3 unpaced
setup failures**. Its report and three failed case files are included here
unchanged. The full matrix and analysis are retained in the separate
[matrix checkpoint](https://github.com/thanawutmalirum29-creator/Wut-Browser/tree/348954961da6e7ebfd9f5771e5e22d8a49908b6f/docs/evidence/transport-matrix-20261215).
None of the observations below replaces those cells or changes that process
exit status. The original failed conjuncts remain unknown because the original
driver did not serialize its baseline.

The first diagnostic milestone, `5e3bb8d32299010ee9d991a5df3a439f48eda54f`, saves
the exact baseline before the unchanged assertion. One new 8 kbps / 2-pane
attempt failed before pacing: pane 0 had `sameDocument=false`, no observed
paints, and a current canvas with `data-frame=1`. A second diagnostic attempt
recorded the old observer's Document as `about:blank`, without a canvas and no
longer attached to the current Window; the actual `/unified.html` Document was
complete and had a painted canvas. These facts identify those new occurrences,
not the cause of every earlier failure.

Two smaller native iframe/init-script probes did not reproduce the defect.
Their original scripts and outputs remain in the archive. The evidence does not
establish a Chromium implementation defect or millisecond cross-clock event
ordering; the failed warmups precede the normal browser/driver clock calibration.

## Reviewed change

Commit `767666b5dea16bb11cebc8fc41001024f4c24ff4` adds a requested-Document
prerequisite to the warmup readiness predicate: its URL must equal the iframe's
requested URL and parsing must have completed before the predicate reads child
receiver globals. Existing Online/data-frame conditions remain. Passive baseline
metadata records observed/current Document scheme, path, readiness and canvas
presence.

The native MutationObserver, pixel sampling, final `sameDocument`/paint
assertion and 15-second warmup timeout remain identical to the original source.
The harness does not rebind a stale observer, fabricate a paint, extend a
deadline, or retry a failed case until it succeeds.

Root independently read the full diff, recomputed all 44 bound original files
and 12 phase-counter identities, and actually reran the four native controls
with the sandbox enabled. The independent raw output and review are archived.

## Focused observations

Each row below is one separate 30-second observation on the reviewed source.
All 16 source inputs remained unchanged before and after each run. Every pane
had a valid current-Document warmup and both complete input ACK bodies inside
the measurement window.

| Aggregate bidirectional TCP payload rate | Panes | Status / process exit | In-window painted updates by pane | Complete valid ACK bodies |
| ---: | ---: | --- | --- | ---: |
| 8 kbps | 2 | measured / 0 | 3, 2 | 4 |
| 32 kbps | 6 | measured / 0 | 5, 5, 4, 5, 4, 4 | 12 |
| 512 kbps | 4 | measured / 0 | 6, 6, 6, 6 | 8 |

These three single observations support the bounded guard. They do not establish
that every intermittent lifecycle failure is eliminated. `measured` remains an
observation status, not a performance or release pass. No full matrix was rerun.
The original plain-loopback, preencoded JPEG, five-second offered scene change,
shared bidirectional payload, fixed-window/drain/abort and concurrent-host-work
limitations still apply. One short native control process overlapped the last
focused observation; no exclusive-machine performance claim is made.

## Rejection controls and retained test development

The final native control script extracts the exact observer, guard and baseline
expression from the reviewed driver. It proves:

1. An initial blank Document with deliberately misleading Online/frame values
   does not satisfy the new guard, although the old readiness predicate accepts it.
2. An untouched real HTTP Document with the original native observer and valid
   sampled pixels satisfies the original baseline.
3. Replacing only that valid observer's stored Document with a detached blank
   Document makes the original baseline fail despite valid current pixels.
4. A missing observer still fails despite a current canvas counter.

The first scratch control incorrectly assumed that a context deliberately
touched while blank would regain a healthy observer after navigation. It failed;
its source, JSON and log are retained. The final control uses a separate untouched
context for the positive case and isolates the stale-Document conjunct. An
intermediate control is also retained. These intentional manipulations are
oracle-sensitivity tests, not rate or production behavior evidence.

## Archive and reproducibility

`originals-and-reviews.zip` contains the 44 files bound by the final verifier,
the final report, the independent root review and native rerun, and the initial
diagnostic review/receipt. `archive-manifest.json` records every member's SHA-256
and size; ZIP CRC and each member were checked against the original bytes.
`verification.json` and `root-independent-review.json` are byte-identical readable
copies of their archived originals.

To audit without executing a browser, verify the ZIP and every member against
the manifest, then inspect the raw reports and the archived verification script.
Original scratch paths document execution provenance. Re-execution may require
relocating those paths to an exact checkout and the pinned browser dependencies;
such relocation must not modify acceptance, timing, arithmetic or sandbox
settings. The three source commits and recorded file hashes identify each
diagnostic revision separately.

At this checkpoint the product candidate remains separately recorded as
`bc3960a2084a55c8ece19bce98538d1b87dd790c`, tested merge
`5d59d7d09358bd045e29fcc65f8afcc21edab477`. Candidate qualification and the next
legacy Cloud input-lifetime repair remain the root agent's separate work. This
test-only checkpoint authorizes no merge or release.
