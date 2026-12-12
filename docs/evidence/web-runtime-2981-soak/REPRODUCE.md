# Reproduce the historical 2981 test

The enclosed `reproduce/runtime-eight-instance-soak-2981/soak.mjs` is the **unmodified original harness**. It resolves its input directory as the sibling `runtime-adaptive-final-2981ffb6/`, reads `snapshot.json`, and verifies the 38 expected product-file hashes before testing and again afterward. It writes new results in its own `evidence/` subdirectory.

The bundle deliberately contains documentation and evidence rather than another deployable product. Supply an independently qualified **2981 distribution** in `reproduce/runtime-adaptive-final-2981ffb6/dist/` when rerunning. The original immutable input was `/workspace/scratch/42faeb953c7a/web-test-tools/runtime-adaptive-final-2981ffb6/dist`. The product sources are identified in the enclosed snapshot's `inputs` map; the old adaptive policy is SHA-256 `59edbf23fbc75e105c883d677ac9b05ccb48a95c6fc9a6d590a5b7fff8dc445c`, not the later sparse-pressure policy.

Use a new temporary directory for each reproduction. Keep the original bundle's `evidence/report.json` and event log untouched. From a separately prepared checkout with its locked Web dependencies installed:

```sh
# Run from that checkout's web/ directory. Set these two paths explicitly.
WUT_SOAK_BUNDLE=/absolute/path/to/handoff-runtime-2981-soak-30m
WUT_2981_DIST=/absolute/path/to/qualified-2981-dist
WUT_SOAK_RUN=$(mktemp -d -t wut-2981-soak-XXXXXX)
cp -R "$WUT_SOAK_BUNDLE/reproduce/." "$WUT_SOAK_RUN/"
cp -R "$WUT_2981_DIST" "$WUT_SOAK_RUN/runtime-adaptive-final-2981ffb6/dist"
ln -s "$PWD/node_modules" "$WUT_SOAK_RUN/node_modules"
node "$WUT_SOAK_RUN/runtime-eight-instance-soak-2981/soak.mjs"
```

Install the repository's locked Playwright dependencies and its Chromium browser before the run. `WUT_TEST_CHROMIUM_EXECUTABLE` may select a qualified Chromium executable; retain the actually reported browser version with the new results. The original run used Chromium 151.0.7922.34. The script needs a Node runtime capable of the current repository's Web tooling and access to disposable local HTTP ports. No GitHub, Cloudflare or game-account session is used.

A successful new run must reach the real 1,800,000 ms target and retain all eight identities, actual saves, 30 checkpoints and integrity assertions. Do not shorten timers, synthesize callbacks, substitute clock readings, remove assertions or reuse the 2981 report for b8. A rerun on a different machine or browser version creates separate evidence, not a bit-identical timing result.

This document describes reproduction; no additional run was performed while packaging this handoff.
