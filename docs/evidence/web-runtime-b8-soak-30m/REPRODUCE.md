# Reproduce the current b8 protocol

Use a fresh temporary directory; keep the supplied evidence immutable. The included original and adapted harnesses differ only in one snapshot-directory literal. Supply the exact independently verified b8 static distribution from the `web-v0.2.0` release in `runtime-adaptive-sparse-final-b8d8d5df/dist/`. The included snapshot lists all 38 expected SHA-256 hashes. `_headers` is included because the local server applies those rules.

From a checkout with the repository's locked Web test dependencies installed:

```sh
WUT_SOAK_BUNDLE=/absolute/path/to/wut-web-b8-soak-30m
WUT_B8_DIST=/absolute/path/to/qualified-b8-dist
WUT_SOAK_RUN=$(mktemp -d -t wut-b8-soak-XXXXXX)
cp -R "$WUT_SOAK_BUNDLE/reproduce/." "$WUT_SOAK_RUN/"
cp -R "$WUT_B8_DIST" "$WUT_SOAK_RUN/runtime-adaptive-sparse-final-b8d8d5df/dist"
ln -s "$PWD/node_modules" "$WUT_SOAK_RUN/node_modules"
node "$WUT_SOAK_RUN/runtime-eight-instance-soak-b8d8/soak.mjs"
node "$WUT_SOAK_RUN/runtime-eight-instance-soak-b8d8/verify-evidence.mjs"
```

Run these commands from that checkout's `web/` directory. Install the locked Playwright browser first. An optional `WUT_TEST_CHROMIUM_EXECUTABLE` must identify the actual qualified Chromium executable. The recorded run used Node24.24.0, Playwright1.62.1 and Chromium151.0.7922.34. A different machine/browser produces a separately qualified result, not identical timing.

The harness verifies all 38 files before and after, requires the true 1,800,000 ms duration and all eight Workers/100 switches/30 checkpoints, and saves raw states under its new `evidence/`. No shortened timer, fake clock, synthetic visibility event, public-game request or browser-security bypass is allowed. The standalone verifier only reads completed raw evidence; it does not launch another browser. Exact published-byte provenance in this bundle is historical evidence rather than a new network request.
