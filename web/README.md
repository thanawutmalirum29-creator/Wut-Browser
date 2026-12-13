# Wut Browser Web Edition

**Web Edition 0.3.3** · [Published site](https://wut-browser-web.pages.dev/)

Open **Cloud Play** and paste the one-time code from a [Direct Host](../docs/cloud-host-container.md). Connect within ten minutes, then choose a saved machine or Auto Cloud for later tabs. Only use hosts you trust. The host operator can see the contents of remote tabs. The production site needs the worker headers in `public/_headers` for HTTPS and WebSocket access.

Build from the complete checkout. Vite includes the local editor and keyboard from `app/src/main/assets/cloud/` in the offline shell. Touch fields in the launcher or use the keyboard button on the active Cloud Play tile. The browser controls input on external pages opened in their own tabs. See the [legacy player setup and platform limits](../cloud/UNIVERSAL.md).

The home screen groups profile tabs, address entry, the cloud player, Orbit Catch, Runtime Lab and saved sites. The profile bar and navigation stay available while longer lists scroll inside the app. Use **+** for another profile. Each has a separate launcher database for saved sites, settings and history. Switching profiles keeps open panes mounted in this window. External login cookies, files and local game storage remain browser-managed and shared.

The legacy **Cloud Play** link opens the trusted host's player in a separate tab. With storage available, the launcher remembers the last HTTPS origin opened in each profile. **Forget address** removes it. Restoring an address makes no connection and says nothing about availability. Check the new tab's address before entering any credentials. The launcher receives no access key, PIN or session token. Storage on the player site is shared across launcher profiles.

Use [the legacy Wut Cloud player](../cloud/README.md) on the player host for multi-screen controls. Start a game, then choose **+ Game**. To add another server in the same tab, select **Change server or key** and **Use another server**. Each additional host must allow the exact HTTPS origin of this player in `WUT_PLAYER_ORIGINS`. Trust the player with credentials for every connected host. Use PIN pairing only on an authorized private network. Public hosts require strong access keys. Older hosts continue to serve their own receiver and controls.

Use the layout menu to arrange streams and **Quality / sound** to set per-game targets. Audio is opt-in before launch. Safari may require a gesture to play sound. Server availability, WebRTC routes, browser capabilities and device resources affect what works. The PWA serves no games over WebRTC itself.

The new shell is identified by its build hash. [Deployment records](docs/DEPLOYMENT.md) describe the previously verified public builds. Physical iPhone and iPad remain untested.

## Historical Web 0.2.0 release

Open **[wut-browser-web.pages.dev](https://wut-browser-web.pages.dev/)**. On **13 December 2026 (Asia/Bangkok)** the dedicated Pages project deployed main commit `77bdf15b382770bb06b3157335887b9f81a60c4c`, shell `b8d8d5df3e8be268ac7de208`. [main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726) passed **5/5 jobs**; all five artifact digests, **31 raw reports** and **38 build files** were independently verified. The current [immutable deployment](https://9f8ccbe4.wut-browser-web.pages.dev/) and primary site matched all **37 HTTP assets and 7 header checks** over strict HTTPS. The earlier actual primary browser run passed **259 assertions** on the identical product bytes; it was not rerun or relabeled for this test-only source change. See [source-bound results](docs/TEST_RESULTS.md). Physical iPhone/iPad, installed iOS PWA and macOS Safari remain **Not Tested**.

Existing users choose when to activate the update; it does not force an active page to reload. Historical [PWA 0.1.1](https://ee363529.wut-browser-web.pages.dev/) and [Local files 0.1.2](https://c7c9fab0.wut-browser-web.pages.dev/) previews remain distinct origins with their own local data. See [deployment and rollback](docs/DEPLOYMENT.md).

The historical [failed main CI 49017891008](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017891008) is preserved. Six reviewed test-only repairs now observe native fullscreen readiness and exact retained Document identity, including real reload negative controls. The fresh main gate above passed; the preview remains distinct from physical-device or complete external-game qualification. **GitHub Preview release [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) is published.** The release targets the exact tested source above; overall progress is recorded in [PROJECT_STATUS.md](../PROJECT_STATUS.md).

Cloudflare serves the static app. Ordinary links connect directly to the game website. The optional Cloud Play host runs Chromium separately.

## What is implemented

- Thai and English; system, light and dark appearance; keyboard, pointer and touch-friendly responsive controls.
- Address entry, saved sites, pinning, favorites, reordering and actual external links with no opener access.
- History of **link-opening requests made from Wut**, with no claim that an external page loaded or is still open.
- Open multiple iframe panes for sites that permit embedding, focus a single tab or show all panes. The launcher does not cap the number of open panes or profiles. Existing frame elements survive launcher setting and list changes.
- Local IndexedDB persistence, multi-window synchronization and export/import of launcher data. Unknown schemas and damaged data are preserved with writes blocked.
- A manifest, icons and an integrity-checked offline app shell. Updates wait for the user's explicit choice; only the requesting launcher reloads after a pane-loss warning.
- Auto, Battery Saver, Balanced and Performance modes adjust the launcher's own motion and rendered-card budget. They do not control game graphics, FPS, memory or external-tab lifecycle.
- English/Thai Home Screen guidance, truthful current display-mode detection, safe-area styling and local owner diagnostics. A normal website cannot confirm that another copy was installed on the Home Screen.
- A local file library with OPFS or explicit IndexedDB fallback, validated hashes, atomic metadata, per-file revisions, per-game deletion, backup/import and quota/persistence status. Stored files are inert; importing an APK does not execute it.
- Orbit Catch, an included original sample using one Worker and checked WebAssembly module per live game. One/two/four-pane views, both fullscreen modes, retained state, explicit local saves and bounded JSON export/import work within the owned runtime.
- Adaptive presentation of that sample uses actual rAF and synchronous drawing timings, plus available device hints. Manual choices remain available. Unknown RAM/GPU/thermal data stay unknown.
- A Session lab with owned cookie, localStorage, IndexedDB, CacheStorage and Service Worker probes. It distinguishes shared origin storage from separately hosted origins and never reads player accounts.

An ordinary website/PWA cannot assign a separate cookie store to each external tab. See [session options](docs/SESSION_OPTIONS.md) and the separately tested [Firefox Containers developer prototype](../extensions/firefox-containers/README.md). The extension is not part of this site's runtime.

## Use and evidence

- [คู่มือภาษาไทย](docs/USER_GUIDE_TH.md)
- [Platform and Wolvesville boundaries](docs/PLATFORM_BOUNDARIES.md)
- [Browser and product test results](docs/TEST_RESULTS.md)
- [Deployment and maintenance](docs/DEPLOYMENT.md)
- [Local files and backup](docs/LOCAL_FILES.md)
- [Owned runtime and limits](docs/OWNED_RUNTIME.md)
- [Actual update and process-restart evidence](docs/PWA_UPDATE_MIGRATION.md)
- [PWA and platform roadmap](docs/PWA_ROADMAP.md)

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

# Profile and cloud checks in the browser matrix
npm --prefix ../cloud ci --ignore-scripts
npx playwright install --with-deps webkit
node tests/web-profiles.mjs webkit
node tests/cloud-play.mjs firefox
# Build the prior Web 0.2.1 checkout at ac7b26463e31cfab5746abbcc101a5351b78fc92 first.
node tests/web-profiles-upgrade.mjs chromium ../baselines/web-021/web/dist
# Needs Linux Chromium, a working browser sandbox and a local turnserver binary
bash tests/loopback-turn.sh node tests/cloud-play.mjs webkit --stream
```

The separate runtime CI matrix also installs Linux WebKit and runs `test:runtime`, `test:runtime-launcher`, `test:runtime-adaptive`, `test:runtime-adaptive-ui`, `test:session-lab` and `test:session-lab-coexistence`. Its update gate builds the exact historic 0.1.1 and 0.1.2 source commits before testing the current real distribution. See [the migration protocol](docs/PWA_UPDATE_MIGRATION.md); changing only a version string is not an update test.

`test:storage` exercises actual IndexedDB races and preservation; `test:pwa` exercises real worker installation, failed/held downloads, manual activation and existing clients; `test:hosting` verifies Pages-style HTML redirects and offline routes after stopping the server; `test:browser` drives the actual application. They use disposable profiles and loopback fixtures. No public-game stress or automated gameplay is performed. Executable overrides `WUT_TEST_CHROMIUM_EXECUTABLE` and `WUT_TEST_FIREFOX_EXECUTABLE` are available for qualified local environments.

`npm run build` type-checks TypeScript, produces Vite assets, and generates a worker with exact SHA-256 integrity values. Serve `dist/` at the origin root over HTTPS (loopback HTTP is suitable for local testing). The deployment requires no server-side code or database. Do not upload source tests, extension test evidence or `node_modules` as the static site.

## Release behavior

The Web version is independent of the Android version. A GitHub workflow tests web changes without building Android. Deploy only a reviewed commit with successful Web CI. Cloudflare production uses the dedicated Wut project and the repository's `web/` root; other projects must remain untouched. See the deployment document for the observed hosting status and configured URLs.

Physical Android browsers, Safari/iPadOS and Microsoft Edge must be tested separately. Desktop viewport sizes, headless Firefox and Android WebView instrumentation are not substitutes for those environments. Complete authenticated Wolvesville gameplay remains unverified.
