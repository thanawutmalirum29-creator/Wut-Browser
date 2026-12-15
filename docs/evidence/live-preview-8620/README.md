# Live Preview verification for 8620e2b

Cloudflare deployment `a666e7d9-ff9f-41e0-a9cd-047b1d263ee2` successfully built exact source `8620e2b2ab386df03d783b14994a0452175f39b3` in 46 seconds. Both the [immutable deployment](https://a666e7d9.wut-browser-web.pages.dev/) and [branch Preview](https://feature-smart-streaming-host.wut-browser-web.pages.dev/) serve build `73c64f71aba5e421fce75e13`.

For each origin, **73 public distribution files / 1,915,675 bytes** match the frozen Web CI distribution. The 74th distribution file is server-only `_headers`; its effective rules were checked against received headers. Before/after manifests are identical. Worker and shell manifest use `no-cache`, hashed assets are immutable, and the strict direct-worker CSP remains intact. Root `/` explicitly returns `public, max-age=0, must-revalidate`.

The Web reviewer used ordinary HTTPS with normal certificate validation and no redirect, header, user-agent or query overrides. Root then independently checked all 146 retained response bodies, original header digests, parsed header rules against actual request routes, curl certificate/redirect/status metadata and both before/after manifests, with zero additional network requests. `branch-canonical.json`, `immutable-canonical.json`, `final-review.json` and `root-review.json` retain this scope.

## Original failures and correction

`original-build-mismatch.json` records that the first request still served old build `078b2da0a4186bd3494bc3c0`. The actual Pages dashboard showed the candidate deployment was skipped and only `web/*` was watched. The source build also consumes the shared receiver under `app/src/main/assets/cloud/`. Root saved and verified both include paths, then retried the exact skipped commit using the existing Preview project. The production branch/pin, access controls, plan and other projects were unchanged. `cloudflare-observation.json` is an authored record of that visible UI work, not a fabricated service API response.

The first header pass mapped source file `index.html` to the `/index.html` rule even though its HTTP request used `/`. Those failed first-pass receipts are preserved. The corrected review applies the unchanged source rules to each actual canonical request URL and records the observed root revalidation policy; it does not pretend the `/index.html` rule applied to `/`. No response, source rule or security assertion was changed to hide a failure.

## Actual browser update

`browser-roundtrip.json` records an existing Cloud Browser profile receiving a waiting update, explicitly activating it, then switching Preview 0.3.6 → Stable 0.3.5 → Preview 0.3.6 through the application's confirmations on the same origin. One saved Wolvesville website, Main profile, English, System theme and Auto/Adaptive remained visible after storage initialization. No game was launched and no saved entry was edited. One ambiguous automation locator and one stale post-reload element were corrected by reading the current dialog/document; neither caused a product failure or changed product behavior.

This is deployed static-byte and browser-tab update evidence. It does not establish physical Android/iPad, installed Safari PWA, real WAN/gameplay or external Host acceptance, and it is not Android/Desktop release approval. `files.json` binds the exact copied receipts to their original hashes and sizes. Original HTTP bodies/headers remain in the local evidence workspace; canonical receipts record their hashes and effective values without cookies or credentials.
