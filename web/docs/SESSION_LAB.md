# Session Lab: controlled storage observations

This separate research page compares **synthetic data written by its owner**. It is not a browser profile implementation and does not isolate external game accounts. It lives at `/session-lab/` and is intentionally not wired into the main launcher, shared service worker or production navigation yet.

The page does nothing to storage until **Write**, **Read** or **Reset** is selected. Language selection is local to the document. Opening the page only displays API availability; it does not seed data, register a worker or send a report.

## What is observed

| Observation | Exact owned location | Meaning |
| --- | --- | --- |
| Cookie | `wut_session_lab_v1`, host-only, path `/session-lab/`, seven-day requested expiry | Synthetic readable cookie, not an HttpOnly authentication cookie |
| localStorage | `wut-session-lab:v1:shared` | One shared synthetic record on this origin |
| IndexedDB | `wut-session-lab-v1` / `records` / `shared` | One committed synthetic record |
| CacheStorage | `wut-session-lab-v1`, exact `/session-lab/marker.json` entry | One stored response containing the synthetic record |
| Service worker | Exact `/session-lab/sw.js` and `/session-lab/` registration; same DB's `worker` key | Worker-written durable record, independently read by a fresh challenged fetch |
| sessionStorage | `wut-session-lab:v1:tab` | A separately generated synthetic session marker and tab ID |

Each **Write** chooses a fresh random durable marker and writes it to all five durable observations. It also chooses a separate session marker in that tab. A tab's synthetic ID is retained by later writes within that page session. No marker comes from a URL, user account or external site.

The five stores are **not one atomic transaction**. A permission, quota, worker or process failure can leave partial data. The page reports the failure and the owner can explicitly read the actual state. It never clears data or switches to a different store to conceal a failure. Web Locks serialize cooperating lab writers where available; they are not an origin-wide security boundary.

**Read** validates existing records and uses a unique nonce in a request that the exact scoped worker must handle. A network 404 cannot satisfy the worker assertion. The worker echoes the nonce and reads its existing IndexedDB record. The page checks that result against its independent read. A worker that is registered but does not control this document is reported as uncontrolled; it is not treated as a passed read.

An explicit **Write** can register the exact owned worker and ask that worker to claim its in-scope clients. This handles a live but uncontrolled document without reloading it. The setup records whether a claim was requested and still requires the actual controller object to match the active registration plus the challenged readback. **Read** never registers or claims a worker.

Before any stored-data mutation, claim against an existing registration, or unregister, the lab performs a bounded, read-only `MessageChannel` nonce/protocol check. It checks the active worker and any waiting/installing replacement, even when every worker has the same script URL. The response must declare this exact protocol/version and return the fresh nonce. Captured worker identities and states are checked again at the mutation boundary. An incompatible replacement blocks the operation without changing stored data or the registration. This is a cooperative protocol check, not a security boundary against arbitrary hostile code on the same origin.

**Reset** first validates all exact owned records. Unknown versions, malformed values or unknown worker identities block the operation. It deletes only the named cookie, two Web Storage keys, two IDB keys, one cache entry and exact worker registration. It keeps the database/cache containers and all other entries. It does not call `clear()`, `deleteDatabase()`, recursive file deletion or origin-wide cleanup. An unknown record is preserved for a newer implementation or manual investigation.

Removing a registration does not detach the worker from a document it already controls. The immediate reset report therefore separates `registered`, `controllerPresent`, `controlling` (the owned worker still controls this document), and `controllerMatchesActiveRegistration`. It does not reload or claim the page to make those values appear simpler. Reset, like Write, can be partial if a later platform operation fails; a detected unknown protocol/schema is rejected before the first mutation.

## Comparing windows

1. Open the lab, choose **Read**, and record the actual starting state.
2. Use **Open another lab window**. The real link uses `target="_blank"` and `rel="noopener noreferrer"`; a new window does not inherit an opener reference.
3. Write in each window in sequence. Read every window after the last write.
4. Compare the five durable hashes and each tab's session hash/ID hash. Distinct tab IDs alone do not demonstrate distinct cookie stores.
5. Repeat with two, four and eight windows. A later write can be visible in all same-origin windows, even though their session markers differ.

The desktop harness uses two different owned loopback hostnames, `127.0.0.1` and `localhost`, with the same port. This is deliberate: cookies ignore port numbers. Two URLs differing only by port would separate origin-based Web Storage/IDB/cache while potentially sharing cookies, so they would be an invalid all-five-store separation demonstration. Cookie paths are routing scopes, not security boundaries against other same-origin code.

## Installed Safari and iOS: not tested

The page includes English and Thai instructions for an owner-run experiment on actual installed instances. Desktop browser results do not settle how an OS/browser version treats multiple Home Screen installations.

Open this exact lab URL in each instance. Read first, write in one instance, read the others, export each observation, then close and reopen them and read again **before writing**. Record the actual version/installation steps separately; the app intentionally does not collect a full user agent. A new icon, an app-like window or a synthetic tab ID is not proof of an isolated external-game session.

The report always marks physical installed Safari testing as `not_tested` because the code cannot certify the owner's physical environment. The owner can attach their own procedure and conclusions outside the exported report. It never claims to enumerate installed apps.

## Report and privacy

Export is an explicit local JSON download. It includes only synthetic marker SHA-256 values, an origin hash, a random current-document ID, the worker challenge/echo, current display context, API availability and explicit limitations. It omits raw markers, full user agent, account information and unrelated cookie/file/database contents. It sends no telemetry and loads no external games.

The page does not promise offline HTML navigation: its narrow worker handles the nonce probe and passes only its exact lab-page navigations through to the real network without caching. Other application paths remain untouched. It does not promise permanent storage, OS-reboot durability, sessionStorage after process death, live-document restoration, or external account isolation.

## Runtime test

Run from the `web` directory with the repository's locked Playwright dependency installed:

```sh
WUT_SESSION_LAB_ENGINES=chromium,firefox,webkit node tests/session-lab.mjs
```

`WUT_TEST_CHROMIUM_EXECUTABLE`, `WUT_TEST_FIREFOX_EXECUTABLE` and `WUT_TEST_WEBKIT_EXECUTABLE` optionally select already qualified binaries. No certificate-error bypass, third-party credentials or external website is required. `WUT_SESSION_LAB_EVIDENCE` selects an output directory.

The harness serves the actual public modules on owned loopback routes and uses the rendered buttons, real noopener links and downloads. It checks the 2/4/8 matrices, separate session markers, two hostname origins, same-tab reload, whole disposable browser-process reopen, read-only storage snapshots, six unknown-schema rejection paths, an unexpected IDB wire type, and exact cleanup while unrelated owned test records survive. Browser-process restart is separate from an OS reboot or installed iOS test.

Runtime results are reported in a separate evidence file with exact source hashes. A missing API or failed read is a failed or unavailable observation, never converted into a proof by injecting fake storage values.

### Initial local result — 12 December 2026

The frozen run at 18:16:42–18:17:15 UTC passed **1,547 assertions**: 514 in each of Chromium 151.0.7922.34, Firefox 153.0 and Linux Playwright WebKit 26.5, plus five setup/source checks. Each engine completed all three populations, seven unknown-data rejection cases, same-tab reload, whole-browser reopen and scoped cleanup. All reported page-error and off-origin-request arrays were empty.

The newly opened page after whole-browser restart had absent sessionStorage in all three engines; the five durable marker reads still matched. That observation is not a promise about a browser's separate session-restoration feature. The final worker controller/challenge assertions passed without a claim request in those final runs. A preceding Firefox diagnostic exercised the explicit claim path on real uncontrolled windows; that diagnostic also preserved its later reload failure. Passing only its exact lab navigations through the worker to the network resolved the observed controller gap in the final run. No platform preference, user-agent override or service-worker mocking was used.

That initial report SHA-256 is `7006430990d2468ed14aa6adcd344dd816dc6f4bc975c60826a13c6668044023`. Its executed test SHA-256 is `2a99e39308f12874118ccd3086df172b72f24ff6117d8036173cccdc51191636`; it predates the same-URL future-worker and truthful post-unregister controller repairs. The report contains all five runtime source hashes before and after execution. English actions and the actual Thai heading/export were checked in each engine, with one Thai full-page capture per engine. These are desktop engine observations, not physical iPhone, iPad, Safari or Home Screen acceptance.

### Reviewed protocol result — 12 December 2026

The final reviewed run at 18:24:19–18:24:53 UTC passed **1,601 assertions**: 532 in each of the same three real desktop engines plus five setup/source checks. It retains every earlier matrix, restart, negative-record and cleanup assertion. It additionally installs an actual incompatible worker at the **same script URL**, first waiting and then activated/controlling. Write and Reset reject its protocol while every stored value and exact native registration/worker identity remains unchanged. After ordinary Reset, all three engines actually still had the owned controller; the report correctly said `registered: false`, `controlling: true`, and `controllerMatchesActiveRegistration: false` without a reload.

The final report SHA-256 is `2619ae1531f15c3ab03cfb998b8ef04dc8b77267fd2e77a2f4bc98d076e7b0c3`; executed test SHA-256 is `3a8f29acf0c39d90f30a9c7c07496e6d5649fae63ed59a861b0d0f96542977f5`. The genuine before-fix failure is retained with SHA-256 `55938d67f19301048ec80f1bc43e2d7995cbddc9e87b1ecdf1e1ae6f6f6e7ddd`: the prior client incorrectly completed Write while a future worker waited. This result proves the controlled compatibility guard and observation semantics; it does not certify coexistence with a separately installed root application worker, physical Safari/iOS installation, external game accounts, or cross-store atomicity.

## Primary references

- [HTML Standard — Web storage](https://html.spec.whatwg.org/multipage/webstorage.html): window session state, shared local state and the absence of a general locking guarantee.
- [RFC 6265, §8.5 — Weak Confidentiality](https://www.rfc-editor.org/rfc/rfc6265#section-8.5): cookies do not provide port isolation; cookie path restrictions are not a security boundary.
- [Service Workers specification](https://www.w3.org/TR/service-workers/): registration scope, clients and fetch events. This lab relies on observed challenge responses, not registration presence alone.
