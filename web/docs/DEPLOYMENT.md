# Static deployment and maintenance

Status checkpoint: 12 December 2026. The dedicated Cloudflare Wut project has **not yet been created at this checkpoint**. Production/preview URLs must be recorded after actual deployment and verification; no placeholder is a usable address.

## Configuration contract

| Setting | Required value |
| --- | --- |
| Repository | `thanawutmalirum29-creator/Wut-Browser` |
| Dedicated project | A Wut-specific Pages project; never reuse ZombiesVsTowers or another site |
| Plan | Free, no paid upgrade or domain purchase |
| Production branch | `main`, after successful reviewed Web CI |
| Preview branch | `feature/web-edition`, then explicit web feature branches |
| Root directory | `web` |
| Node version | `24.24.0` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Build watch include paths | `web/*`, `web/**` as supported by the dashboard |
| Server runtime/resources | None: no Functions, database, KV, Durable Objects, game API or remote browser |

The complete app is static. Configure Git integration to rebuild from the repository. Android source changes must not trigger a web build; web changes must not invoke the Android release/signing workflow. `.github/workflows/web.yml` runs locked dependency installation, build, real Chromium/Firefox product/storage/update tests and artifact capture separately.

Cloudflare's published Free Pages limits at this checkpoint include **500 builds/month**, **one concurrent build**, **20,000 files/site**, **25 MiB/file** and a **20-minute build timeout**. These are hosting limits, not capacity promises for third-party games. More players do not create server-side game computation or session storage in this project. See [official limits](https://developers.cloudflare.com/pages/platform/limits/) and [build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/).

## Headers and cache

`public/_headers` becomes `dist/_headers`: strict self-hosted scripts/styles/connect/worker assets, no objects, same-origin embedding of Wut itself, HTTPS third-party iframe sources, `nosniff`, no referrer, and no camera/microphone/location/payment/USB permissions in the launcher. This does not change any target game's response headers.

The worker and shell manifest are revalidated. Vite content-hashed assets are immutable. `build-shell.mjs` emits the exact allowlist and SHA-256 integrity for each owned offline resource. It does not cache arbitrary routes or game resources. Do not add a wildcard runtime cache or automatic `skipWaiting`/client reload.

Pages redirects HTML filename URLs to clean routes. The worker therefore precaches `/` and `/lab/`, using integrity hashes of the corresponding built HTML files, and deliberately refuses redirects during installation. `test:hosting` verifies these real301 aliases, exact cached bytes and both offline routes with the owned server stopped. See [Cloudflare's documented HTML routing](https://developers.cloudflare.com/pages/configuration/serving-pages/). A successful local routing regression is not a substitute for checking the deployed worker and headers.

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
