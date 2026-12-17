# Static deployment and maintenance

## Production and preview since Web 0.3.5

Keep the Pages build command as `npm run build` from `web`. Branch builds compile Web Preview from source. On `main`, Pages uses the public release ZIP pinned by SHA-256 in `web/production-web.json` and verifies the signed `wut-update.json` from the same release. The [Stable release workflow](../../docs/RELEASE_PIPELINE.md) promotes the pin after verifying the public downloads and checks the [primary site](https://wut-browser-web.pages.dev/) before it finishes.

### Recover a skipped production build

1. Compare the pin with [GitHub Latest](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/latest) and check the deployment for the exact `main` commit. A **Skipped** deployment leaves the previous site in place. Check [commit skip flags](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/#skipping-a-build-via-a-commit-message), branch controls and watch paths.
2. If the pin is correct, retry that deployment in Pages. Keep `main` fixed while a release is running. After publication, a new commit in a watched path without skip flags can also trigger Pages. Reuse the verified archive and the existing origin.
3. Compare `/`, `/sw.js`, `/shell-manifest.json`, `/network/network.json` and `/network/direct-worker.js` with the ZIP, and `/wut-update.json` with the separate signed release asset. For [v0.4.6](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/v0.4.6), the expected shell build is `1307a48a4efbc95de9b71aec`. In an existing tab, save work and choose **Settings → Install and update → Check for updates → Update this page**. Keep the site's local data.

### Build watch paths

Pages build watch paths must include both `web/*` and `app/src/main/assets/cloud/*`. The Web build imports its shared receiver through `scripts/network.mjs` and copies those Android assets into `dist/network/`; a receiver-only change is therefore a Web input change. Watching only the project root can skip a required deployment even when Web CI passes. Pages' `*` wildcard includes nested paths, as documented in [build watch paths](https://developers.cloudflare.com/pages/configuration/build-watch-paths/).

On 15 December 2026 at 02:18 Asia/Bangkok, Preview deployment `a666e7d9-ff9f-41e0-a9cd-047b1d263ee2` succeeded in 46 seconds from exact source `8620e2b2ab386df03d783b14994a0452175f39b3`. The previous automatic attempt had been skipped with the old `web/*`-only filter. The dashboard now confirms both required include paths, no exclude paths, and the unchanged `main` production branch. The [immutable Preview](https://a666e7d9.wut-browser-web.pages.dev/) and [branch alias](https://feature-smart-streaming-host.wut-browser-web.pages.dev/) are separate from Production. Both origins match all 73 public distribution files (1,915,675 bytes each) and their effective security/cache rules; the server-only `_headers` is verified through responses. Root `/` uses Pages' `public, max-age=0, must-revalidate`, while the worker and shell manifest use their explicit `no-cache` rules. A real Cloud Browser manually activated the waiting update and completed Preview 0.3.6 → Stable 0.3.5 → Preview 0.3.6 on the same origin, retaining one saved website, Main profile, English, System theme and Auto/Adaptive. The [source-bound evidence](../../docs/evidence/live-preview-8620/README.md) retains the original skipped-build mismatch and initial header-oracle correction. This does not establish physical iPad/PWA or gameplay acceptance. Android/Desktop release qualification remains separate.

Status checkpoint: **13 December 2026 (Asia/Bangkok)**. The dedicated **`wut-browser-web`** Cloudflare Pages project serves **Web 0.2.1 Preview** at **[https://wut-browser-web.pages.dev/](https://wut-browser-web.pages.dev/)**. Existing projects were left intact. The account plan screen was checked during the initial 12 December deployment: **Free, $0, Current plan**. This release adds no paid upgrade, custom domain, Functions, database or storage binding.

## Verified production deployment — 0.2.1 Preview with profiles

On 13 December 2026 at 04:24:45 UTC the [Cloudflare check](https://github.com/thanawutmalirum29-creator/Wut-Browser/runs/150929823758) reported successful deployment of [main ac7b264](https://github.com/thanawutmalirum29-creator/Wut-Browser/commit/ac7b26463e31cfab5746abbcc101a5351b78fc92) after [PR #11](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/11). This release of the launcher uses shell `7f46fe7e1e852701d05fd17a` and supports profiles and opening a trusted Cloud Play host in a separate tab. The Web 0.2.2 candidate and Cloud Server 0.1.5 have separate gates.

- [Web CI 49066426668](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49066426668) passed. The downloaded [static artifact](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49066426668/artifacts/16656237673) matched GitHub's SHA-256, the recorded main SHA and the Web tree. All 54 distribution files matched an independent build of that Web tree.
- The [primary origin](https://wut-browser-web.pages.dev/) returned all 53 public files over HTTPS with status 200, identical bytes and the five security headers configured in `_headers`. The [immutable deployment](https://7590c03f.wut-browser-web.pages.dev/) also matched for the homepage, service worker and shell manifest. The [HTTP receipt](pages-0.2.1-7f46fe.json) records timestamps, paths, hashes and cache policies.
- These checks establish delivery of the static launcher. Connecting to a player's game server requires a separate test using that server's address and authorization.

## Earlier production deployment — 0.2.1 Preview

| Item | Verified value |
| --- | --- |
| Primary URL | <https://wut-browser-web.pages.dev/> |
| Immutable URL | <https://b22ffb9d.wut-browser-web.pages.dev/> |
| Deployment | `b22ffb9d-5e85-487e-8ab5-b63af9b73b39`, Production/main, success at04:51Asia/Bangkok, displayed22s |
| Exact source | `f99739f58ff2beb8272486852b834b27b738c433` |
| Full tree / Web tree | `ad86d1f734474c0168540b5939c17418b5f12b12` / `8be12183389cedae4ea95db96fe130b182cd20d6` |
| Product | Web0.2.1, shell`f1a18ac265fb3e88b4ef7626`, Lab closure`62e7a3003097312cd1a949e0`; 54build files/47owned offline assets |
| Exact-main functional CI | [Web49030758487](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030758487)5/5 and [prototype49030758401](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030758401)4/4; all9original ZIPs checked |
| Original current-product UI run | [Previewaa3ae431](https://aa3ae431.wut-browser-web.pages.dev/), actual303assertions in Chromium/Firefox; source and original dates retained |
| Formal release/tag | Pending independent actual30/60/120minute [CI49030085551](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49030085551); not yet published |

[Current main evidence](../../docs/evidence/local-runtime-lab-main-ci-49030758487/README.md) retains52raw browser reports, source manifests and the exact54-file distribution. [Fresh deployment observation](../../docs/evidence/local-runtime-lab-production-b22ffb9d/cloudflare-observation.json) and original Cloudflare log bind this deployment to f997. [Root-reviewed HTTP-only evidence](../../docs/evidence/local-runtime-lab-production-b22ffb9d/ROOT_REVIEW.json) binds53primary responses/7headers and3immutable responses to those exact CI files. The first attempt remainsFAILED286 after an immutable20s timeout; the scoped second attempt requested only the3missing immutable URLs with the same deadline/strictTLS and passed. There were0repeatedprimary requests and no new303-assertion UI run. The old main2d9 Firefox failure remains preserved along with its narrow timer-observer correction.

Cloudflare settings were inspected: dedicated `wut-browser-web`, Production branch`main`, root`web`, build`npm run build`, output`dist`, Node24.24.0, build system3, cache disabled, no bindings/Functions. Existing projects and plan remain unchanged. [Settings observation](../../docs/evidence/local-runtime-lab-ci-49028174482/cloudflare-settings-observation.json) records Preview/Production branch configuration. The existing Web0.2.0 public assets below remain available as a rollback baseline.

## Historical production deployment — released 0.2.0

| Item | Verified value |
| --- | --- |
| Primary URL | <https://wut-browser-web.pages.dev/> |
| Immutable URL | <https://9f8ccbe4.wut-browser-web.pages.dev/> |
| Deployment ID / result | `9f8ccbe4-b61a-46cb-af65-b73350a5bc68` / **Success**; live Dashboard identifies **Production / main** |
| Main source | `77bdf15b382770bb06b3157335887b9f81a60c4c` |
| Full source tree | `1b7ba73295539d4560b7439d8ff0a0547afc852d` |
| Historical reviewed PR source | `48473ddee336d0b4510f72700c93f7c4b26dc7e7` / [PR #7](https://github.com/thanawutmalirum29-creator/Wut-Browser/pull/7) |
| Historical tested PR merge | `be3e208fd0332caf4dd29a8af182ff51653e4e8f`; its full tree equals the actual main merge: `6986b562e6175b0bc6d05862bb1066448de9d370` |
| Current Web tree / shell | `9428f831109bb1dc35c3259d5d0117a1e050efa2` / `b8d8d5df3e8be268ac7de208` |
| Historical PR Web CI | [49017062468 — all 5 jobs passed](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49017062468); 31 raw reports checked, 38 distribution files matched |
| Historical reviewed Preview | <https://7880b2c0.wut-browser-web.pages.dev/>; 37 HTTP resources and 7 header checks matched the CI artifact |
| Original primary browser acceptance | **259 assertions passed**, Chromium 151.0.7922.34 / Firefox 153; **13 December, 02:44:25–02:45:02 Bangkok** |
| Current main CI | [main CI 49019346726](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49019346726): **5/5 jobs passed**; 5 ZIP digests/sizes and 31 raw suite reports independently checked |
| Current byte binding | All 38 CI build files equal the reviewed `b8d8…` build; 37 primary HTTPS assets and 7 header checks passed |
| GitHub Web Release | [`web-v0.2.0`](https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/tag/web-v0.2.0) published as a **prerelease**, 13 December 2026 at **03:09:03 Asia/Bangkok**, targeting exact main `77bdf15` |

The original primary browser test at main merge `15812c74963aa6b8aca86dd3089c73c90b6b759a` used strict certificate validation and matched all 37 served resources to the qualified CI artifact. It exercised two real owned Worker/WASM instances, retained documents, local binary/save/backup operations, offline reads and a restored instance, with no page errors or off-origin requests. Its unchanged report SHA-256 is `8f06f4ae213c9f6b74d99410e2099750dec1ac6d68dd90a15742a18cde4ed967`. The original [PR gate bundle](../../docs/evidence/web-release-0.2.0/handoff.json) remains historical evidence. The new [current gate receipts](../../docs/evidence/web-release-0.2.0/main-ci-49019346726/handoff.json) and [31-report verification](../../docs/evidence/web-release-0.2.0/main-ci-49019346726/all-artifacts-verified.json) bind the current source and deployment to the same product bytes; they do not count the 259 assertions as a new browser run.

Cloud Browser also observed a real existing 0.1.0 client discover the pending update. With no owned iframe open, the explicit confirmation activated 0.2.0 and preserved Thai/dark/Auto settings and one saved item. This is an observed desktop update, not physical iOS installation or continuous-gameplay proof. See [the complete test scope](TEST_RESULTS.md) and [migration protocol](PWA_UPDATE_MIGRATION.md).

The failed main run `49017891008` remains in the evidence history. Its Firefox fullscreen observation was repaired with bounded native-state/layout readiness and a single trusted menu action; the exact original event sequence remains unproven. The WebKit test had used a numeric `timeOrigin` reading as Document identity. The replacement retains the actual native Document handle, existing nonces/frames, raw clocks and real reload negative controls. These six test-only changes passed the fresh main gate without changing the `b8d8…` product build. This is still a preview with the device limits listed in [TEST_RESULTS.md](TEST_RESULTS.md).

## Historical Web0.2.0 public release verification

The published release has 10 assets with API sizes/digests matching the reviewed frozen files. The static ZIP, evidence ZIP and SHA256SUMS were independently downloaded through actual browser download events and checked: 38 static files, 116 evidence entries, 31 raw CI reports and nine checksum entries match. See the [postpublication receipt](../../docs/evidence/web-release-0.2.0/publication/independent-postpublication-verification.json), SHA-256 `bb9dbac6e3fc0c94109570328f6ad7ab2effef218be015d7ce856a3d41774a71`. This verifies public delivery; it adds no new functional, physical-device or external-game test claim.

## Historical first deployment — 12 December 2026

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

At that first checkpoint the reviewed `main` transition was still pending. It is now recorded separately above: Android v0.1.3 completed its signed Preview release, PR #7 merged, and the dedicated Pages project deployed the exact main merge. The first-deployment results remain evidence only for the earlier shell.

## Configuration contract

| Setting | Required value |
| --- | --- |
| Repository | `thanawutmalirum29-creator/Wut-Browser` |
| Dedicated project | `wut-browser-web`; never reuse ZombiesVsTowers or another site |
| Plan | Free, no paid upgrade or domain purchase |
| Production branch | `main`; the initial deployment used `feature/web-edition` |
| Preview branch | Existing custom branch includes `*` and `feature/web-*`, with no exclusions; `feature/smart-streaming-host` is the current reviewed Preview branch |
| Root directory | `web` |
| Node version | `24.24.0` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Build watch include paths | `web/*` and `app/src/main/assets/cloud/*`, saved and verified in the dashboard on 15 December 2026 |
| Server runtime/resources | None: no Functions, database, KV, Durable Objects, game API or remote browser |

The complete app is static. Configure Git integration to rebuild from the repository. Android-only Kotlin, resources and build configuration do not trigger a Pages build; the shared receiver under `app/src/main/assets/cloud/` does. Pages remains a static Web deployment and never invokes Android release/signing. The repository's GitHub workflows retain their separate qualification and release gates for shared inputs.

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
