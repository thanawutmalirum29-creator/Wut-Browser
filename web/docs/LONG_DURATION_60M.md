# Independent 60-minute owned-runtime gate

13 December 2026 (Asia/Bangkok). This branch, `feature/web-long-run-60m-ci`, requests a separate **60 actual minute** run for the duration matrix in [Issue #3](https://github.com/thanawutmalirum29-creator/Wut-Browser/issues/3). It does not cancel, replace, or shorten the existing [120-minute run 49023945763](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49023945763).

The source starts from published `a34cd3ca6f1c3502fc43be5ec3071bf4b0ef7dbf`, tree `2ee50458c026c7eccda4b84d21c34a3ac910f388`. Only the push branch and the default duration in the workflow change, plus this explanation. Product bytes remain the released Web 0.2.0 shell `b8d8d5df3e8be268ac7de208`; this is not qualification of the separate Web 0.2.1 candidate.

- `web/tests/runtime-soak.mjs` remains SHA-256 `8aede1acdd4ec3a42fda1d726cc87df74d1168e4b1e8844b97ed5f218205ac42`.
- `web/tests/runtime-visibility-witness.mjs` remains SHA-256 `46159dba2fc853621a6108296110d72c4da612122057180878ae3b2ae52ecf14`.
- The same protocol exercises 1/2/4/8 owned instances, 100 tab switches, two/four panes, advancing real WASM saves and retained Worker identities. Completion requires 60 checkpoints and actual monotonic elapsed time of at least 3,600,000 milliseconds.
- Native visibility observations remain passive. They do not override `document.hidden`, guarantee OS scheduling, or substitute for physical iOS/background testing.
- CI has read-only repository permissions, credential persistence disabled, cancellation disabled and original evidence retained even after failure.

At source publication this is a **requested run, not a passing result**. Final status requires the actual run, its elapsed-time record, all 480 save files, complete source/distribution hashes and the original GitHub artifact. The existing 30-minute result and the separate 120-minute job retain their own identities.
