# Wut Browser Web Edition

**Web 0.1.0 preview** is a static, local launcher for real websites. It uses the user's browser engine and stores Wut settings, saved entries and launch requests on that device. Wolvesville opens at its [official address](https://www.wolvesville.com/?play).

Open the deployed preview: **[wut-browser-web.pages.dev](https://wut-browser-web.pages.dev/)**. The [initial immutable deployment](https://6bee9362.wut-browser-web.pages.dev/) was built from `19e256f829336e5f09534bf6f657b5b2c1e305df` after [Web CI passed](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991873507). This remains a preview; the device and game limitations below still apply.

There is no game backend, remote browser, game rendering service, central account database, reverse proxy, analytics collector or credential relay. Cloudflare serves this app's static files. Game requests go directly from the user's browser to the game site.

## What is implemented

- Thai and English; system, light and dark appearance; keyboard, pointer and touch-friendly responsive controls.
- Address entry, saved sites, pinning, favorites, reordering and actual external links with no opener access.
- History of **link-opening requests made from Wut**, with no claim that an external page loaded or is still open.
- Two optional iframe panes for sites that permit embedding, plus an owned Playground for local capability checks. Existing frame elements survive launcher setting and list changes.
- Local IndexedDB persistence, multi-window synchronization and export/import of launcher data. Unknown schemas and damaged data are preserved with writes blocked.
- A manifest, icons and an integrity-checked offline app shell. Updates wait for the user's explicit choice; only the requesting launcher reloads after a pane-loss warning.
- Auto, Battery Saver, Balanced and Performance modes adjust the launcher's own motion and rendered-card budget. They do not control game graphics, FPS, memory or external-tab lifecycle.

An ordinary website/PWA cannot assign a separate cookie store to each external tab. See [session options](docs/SESSION_OPTIONS.md) and the separately tested [Firefox Containers developer prototype](../extensions/firefox-containers/README.md). The extension is not part of this site's runtime.

## Use and evidence

- [คู่มือภาษาไทย](docs/USER_GUIDE_TH.md)
- [Platform and Wolvesville boundaries](docs/PLATFORM_BOUNDARIES.md)
- [Browser and product test results](docs/TEST_RESULTS.md)
- [Deployment and maintenance](docs/DEPLOYMENT.md)

The Android app is built from the repository's `app/` and `core/` directories. Its dependencies, version, workflows and signing are separate. Web files never participate in an Android APK build.

## Develop and test

Use Node 24.24.0 (the tested CI version) and npm. Dependencies are exact versions in `package-lock.json`.

```sh
cd web
npm ci
npm run dev
```

Development mode deliberately does not register a service worker. To test the actual offline/update behavior, build and serve the production output:

```sh
npm run build
npm run preview
```

Run real owned-fixture tests after building:

```sh
npx playwright install --with-deps chromium firefox
npm test
```

`test:storage` exercises actual IndexedDB races and preservation; `test:pwa` exercises real worker installation, failed/held downloads, manual activation and existing clients; `test:hosting` verifies Pages-style HTML redirects and offline routes after stopping the server; `test:browser` drives the actual application. They use disposable profiles and loopback fixtures. No public-game stress or automated gameplay is performed. Executable overrides `WUT_TEST_CHROMIUM_EXECUTABLE` and `WUT_TEST_FIREFOX_EXECUTABLE` are available for qualified local environments.

`npm run build` type-checks TypeScript, produces Vite assets, and generates a worker with exact SHA-256 integrity values. Serve `dist/` at the origin root over HTTPS (loopback HTTP is suitable for local testing). The deployment requires no server-side code or database. Do not upload source tests, extension test evidence or `node_modules` as the static site.

## Release behavior

The Web version is independent of the Android version. A GitHub workflow tests web changes without building Android. Deploy only a reviewed commit with successful Web CI. Cloudflare production uses the dedicated Wut project and the repository's `web/` root; other projects must remain untouched. See the deployment document for the observed hosting status and configured URLs.

Physical Android browsers, Safari/iPadOS and Microsoft Edge must be tested separately. Desktop viewport sizes, headless Firefox and Android WebView instrumentation are not substitutes for those environments. Complete authenticated Wolvesville gameplay remains unverified.
