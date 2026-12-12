# Web Edition: platform boundaries and compatibility

Research and development date: 12 December 2026. This file separates browser API capability, owned-fixture results and actual game observations. A successful build does not establish game compatibility.

## Product boundary

Wut Web is a local launcher and an optional two-pane workspace. The browser running Wut provides the rendering engine. Static hosting delivers only Wut assets; it does not render games, manage game sessions, receive game passwords, proxy game traffic or run a database for play.

An external launch is a user request to open the original URL. The launcher cannot verify whether the browser opened the tab, whether navigation completed, whether an external tab remains open, or subsequent navigation or login state. Saved entries, pins, favorites and launch history are launcher records. Removing an entry does not close an external game tab.

Optional iframes connect directly to the supplied site. The target may refuse embedding or restrict authentication, storage, audio, fullscreen or navigation. A frame load event cannot reliably establish that cross-origin game content worked. Wut provides an external-open fallback and does not remove headers or route the site through a reverse proxy. Open frame elements remain intact when launcher settings, saved entries or history change. Only an explicit pane close or confirmed reload/update destroys their current page.

## Independent sessions

Ordinary page JavaScript cannot assign an independent cookie store to every external tab. Splitting Wut's own saved data by item ID does not split a game's cookies, IndexedDB, CacheStorage, service workers or account state. Third-party storage partitioning is keyed by browser privacy rules such as top-level site and embedded origin, not by an arbitrary Wut pane ID. Two equivalent embeds under one top-level site therefore do not establish independent profiles.

An initial owned same-origin test ran on Chromium Headless Shell 151.0.7922.34 and Playwright Firefox 153.0. Each engine passed 34 assertions demonstrating that two normal pages in the same browser context share cookies, localStorage, IndexedDB and CacheStorage while sessionStorage is contextual. These were platform qualification tests before the product existed, not product isolation acceptance.

The separate `extensions/firefox-containers/` prototype uses Firefox's actual `contextualIdentities` and `tabs.create({cookieStoreId})` APIs. Its own evidence and limitations must be read before claiming support. It is not part of the ordinary PWA and has not been submitted to an extension store. Browser profiles or native companion applications could provide other boundaries, but Wut Web cannot create those through a portable page API. No Chrome/Safari companion or extension has been implemented.

## Wolvesville observations

Official URL: <https://www.wolvesville.com/?play>.

One terminal GET at 13:18:46 UTC returned HTTP 403 with a BunnyShield challenge document, not the game document. The response did not contain CSP or X-Frame-Options, but that absence says nothing about the actual game document's policy. No challenge bypass or repeated probing was attempted.

One authorized Cloud Chrome top-level visit progressed from “Loading sounds” to an unchecked terms/age-consent screen. Terms were not accepted, no account was logged in during this continuation, and no match was played. An Android API35 page smoke reached “Loading sounds”; this also does not establish initialized gameplay.

A further single authorized top-level visit on **13 December 2026 around 03:20 Asia/Bangkok** progressed from the loading-sounds screen to the authentication-choice page, showing Google/Facebook/Apple/email options and an existing-account sign-in control. No account or terms action was taken. This is a direct Cloud Chrome observation, not an embedded Wut pane, Android WebView or installed iOS PWA result. See the [minimal observation receipt](../../docs/evidence/wolvesville-web-20261213/official-page-observation.json), SHA-256 `c537dc6389c626ce8785230259a53cbdd3d5323c239cd7db385696e0ae352dbe`.

At this checkpoint, actual game-document CSP/frame-ancestors/X-Frame-Options, successful embedding, login redirects, authenticated WSS, audible sound, WebGL gameplay, background recovery and sustained gameplay remain **Not Verified**. Wut's default Wolvesville action is an external link to the official site. Header observations from a challenge, viewport simulation or ordinary page loading cannot replace those tests. No public game site is used for repeated isolation or stress tests.

## Performance and lifecycle

Launcher modes change its own animations and initial card-rendering budget. Page Visibility and reduced-motion preferences affect launcher effects. Hardware concurrency and Device Memory, if available, are browser-reported hints; Device Memory is a coarse device estimate, not game RAM. Battery data is optional and obtained only when the settings panel needs it. No external-game FPS, ping, GPU utilization or memory figure is fabricated.

The launcher does not suspend or reload an embedded game as a performance policy. It cannot prevent browser timer throttling, graphics suspension, tab discard, operating-system termination or remote game disconnection. JavaScript heap, sessionStorage and live WebSocket connections are not promised across process death.

## PWA and updates

The service worker manages an exact allowlist of Wut-origin static assets. It does not runtime-cache cross-origin game requests or treat a game as playable offline. App-shell readiness is reported only after the active worker acknowledges its complete cache.

An installed update waits. A user may explicitly choose to activate it and reload the current launcher page after a warning about embedded panes. Other launcher clients and external game tabs receive no forced reload. Browser/PWA installation varies by platform and must not be inferred merely from a responsive layout or manifest file.

## Compatibility status at this checkpoint

| Environment | Actual access | Product/runtime status |
| --- | --- | --- |
| Chromium Headless Shell 151, Linux | Available; owned platform qualification passed | Product acceptance pending |
| Playwright Firefox 153, Linux | Available; owned platform qualification passed | Product acceptance pending |
| Official Firefox 162 + GeckoDriver 0.37.1 | Available; actual developer add-on and owned fixtures tested | Separate Containers prototype: 1,159 assertions passed; see [session evidence and limitations](SESSION_OPTIONS.md) |
| Cloud Chrome | Authorized live browser available | Official page observation above; product production smoke pending |
| Microsoft Edge | No actual environment used | **Not Tested** |
| Safari macOS | No actual environment used | **Not Tested** |
| iOS / iPadOS Safari and Home Screen | No actual environment used | **Not Tested** |
| Physical Android browser / installed Web PWA | No actual environment used | **Not Tested** |

Android WebView instrumentation belongs to the Android Edition and is not a Chrome-for-Android Web Edition acceptance result. Desktop mobile-sized viewports test responsive layout only.

## Primary references

- Same-origin policy: <https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy>
- Firefox state partitioning: <https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/State_Partitioning>
- Contextual identities and permissions: <https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Work_with_contextual_identities>
- Container tab creation: <https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/create>
- Frame-ancestors: <https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors>
- X-Frame-Options: <https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Frame-Options>
- PWA installation: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable>
- User-chosen service-worker updates: <https://developer.chrome.com/docs/workbox/handling-service-worker-updates>
- WebKit background power/lifecycle: <https://webkit.org/blog/8970/how-web-content-can-affect-power-usage/>
- iPadOS element fullscreen: <https://webkit.org/blog/13966/webkit-features-in-safari-16-4/>
- Home Screen app storage: <https://webkit.org/blog/14787/webkit-features-in-safari-17-2/>
- Cloudflare Pages Git integration: <https://developers.cloudflare.com/pages/get-started/git-integration/>

References describe capabilities and constraints. Runtime claims require the corresponding evidence in `TEST_RESULTS.md` when available.
