# Static deployment and maintenance

Status checkpoint: **12 December 2026**. The dedicated **`wut-browser-web`** Cloudflare Pages project is deployed and serves the Web 0.1.0 preview at **[https://wut-browser-web.pages.dev/](https://wut-browser-web.pages.dev/)**. Existing projects were left intact. The account plan screen was checked: **Free, $0, Current plan**. No paid upgrade, custom domain, Functions, database or storage binding was created.

## Observed first deployment

| Item | Actual value |
| --- | --- |
| Public preview URL | <https://wut-browser-web.pages.dev/> |
| Immutable deployment URL | <https://6bee9362.wut-browser-web.pages.dev/> |
| Deployment ID | `6bee9362-4a4c-4181-92a7-1ec655490784` |
| Source commit | `19e256f829336e5f09534bf6f657b5b2c1e305df` |
| Source Web CI | [48991873507 — passed](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/48991873507) |
| Deployment completion | 12 December 2026, **22:35:22 Asia/Bangkok / 15:35:22 UTC** |
| Build result | Success, 23 seconds; 13 served static files and 5 valid header rules |
| Shell build | `639d1c2675a1028ef41f0419` |
| Initial production branch | `feature/web-edition`, temporarily used to verify the preview before the reviewed merge |
| Build watch paths saved in dashboard | Include `web/*`; the dashboard's prefix wildcard includes nested Web paths |

The primary URL's 12 shell resources and worker matched the CI artifact byte for byte over HTTPS. Root, worker and both manifests also matched at the immutable URL. The live Cloud Chrome browser opened the real app, showed its offline-ready indicator, switched to Thai/dark appearance and retained both after reload. Fullscreen was denied by that browser and the app displayed the actual failure; no successful fullscreen or physical PWA-install claim is made. See [test results](TEST_RESULTS.md) and the [deployment observation](evidence/2026-12-12/deployment-initial.json).

A separate strict-HTTPS live run finished at **22:45:09 Asia/Bangkok /15:45:09 UTC** with **102 assertions passed** across Chromium151 and Firefox153. Both loaded the actual root app and owned Playground offline, while an uncached network request failed; there were no page errors or off-origin page requests. Fresh disposable trust databases used only the CA already trusted by this managed host. Certificate validation stayed enabled and separate negative certificate controls passed. The initial environment-blocked attempts remain documented in the test report.

**Remaining branch-management step at this checkpoint:** after Android's pending release gate and the Web PR review finish, merge Web into `main`, change the dedicated Pages production branch to `main`, and record that deployment separately. The initial deployment above is real; it is not evidence that the main-branch transition has already happened.

## Configuration contract

| Setting | Required value |
| --- | --- |
| Repository | `thanawutmalirum29-creator/Wut-Browser` |
| Dedicated project | `wut-browser-web`; never reuse ZombiesVsTowers or another site |
| Plan | Free, no paid upgrade or domain purchase |
| Production branch | Target `main` after reviewed merge; initial deployed preview uses `feature/web-edition` |
| Preview branch | `feature/web-edition`, then explicit web feature branches |
| Root directory | `web` |
| Node version | `24.24.0` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Build watch include paths | `web/*` saved in the dashboard |
| Server runtime/resources | None: no Functions, database, KV, Durable Objects, game API or remote browser |

The complete app is static. Configure Git integration to rebuild from the repository. Android source changes must not trigger a web build; web changes must not invoke the Android release/signing workflow. `.github/workflows/web.yml` runs locked dependency installation, build, real Chromium/Firefox product/storage/update tests and artifact capture separately.

Cloudflare's published Free Pages limits at this checkpoint include **500 builds/month**, **one concurrent build**, **20,000 files/site**, **25 MiB/file** and a **20-minute build timeout**. These are hosting limits, not capacity promises for third-party games. More players do not create server-side game computation or session storage in this project. See [official limits](https://developers.cloudflare.com/pages/platform/limits/) and [build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/).

## Headers and cache

`public/_headers` becomes `dist/_headers`: strict self-hosted scripts/styles/connect/worker assets, no objects, same-origin embedding of Wut itself, HTTPS third-party iframe sources, `nosniff`, no referrer, and no camera/microphone/location/payment/USB permissions in the launcher. This does not change any target game's response headers.

The worker and shell manifest are revalidated. Vite content-hashed assets are immutable. `build-shell.mjs` emits the exact allowlist and SHA-256 integrity for each owned offline resource. It does not cache arbitrary routes or game resources. Do not add a wildcard runtime cache or automatic `skipWaiting`/client reload.

Pages redirects HTML filename URLs to clean routes. The worker therefore precaches `/` and `/lab/`, using integrity hashes of the corresponding built HTML files, and deliberately refuses redirects during installation. `test:hosting` verifies these real 301 aliases, exact cached bytes and both offline routes with the owned server stopped. See [Cloudflare's documented HTML routing](https://developers.cloudflare.com/pages/configuration/serving-pages/). Live worker bytes, shell integrity and response headers were checked separately after deployment.

## Release checklist

1. Update Web `package.json` and the lockfile for a new Web version. Keep Android version/signing independent.
2. Run `npm ci`, `npm run build`, and `npm test`; inspect failures and screenshots. Record exact commit, engine versions, source hashes and material limitations.
3. Open the Web PR. Require a successful Web CI for its reviewed source before merging. Android files need their own gates when they change.
4. Review the preview URL, actual HTTPS headers, manifest, all shell assets, real saved data, split Playground and manual update UX. Do not infer physical-device compatibility from viewport resizing.
5. Merge, let the dedicated project deploy production, and verify the actual production URL and source commit. Record deployment ID, URL and build status here.
6. Users with open pages choose their own update time. Do not push a forced-reload worker to expedite rollout.

## Recovery and local data

A prior successful static deployment may be selected through Cloudflare's normal rollback UI when needed. Confirm the deployed source and verify it afterward. Do not delete projects or clear user data. A rollback must not silently downgrade an IndexedDB schema; incompatible clients deliberately stop writes and preserve records. An explicit application update remains available so a newer reader can become active.

No private signing key or deployment token belongs in this directory. Git integration is configured through the already authorized account; normal maintenance does not require pasting credentials into chat or source files.
