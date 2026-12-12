# Wut Containers: Firefox developer prototype

This extension opens ordinary websites in real Firefox containers. Every new session gets a new `cookieStoreId`; reopening a retained session reuses that exact ID. The separate web dashboard in this repository is not the isolation mechanism.

## Load locally

Use Firefox 153 or later. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select this directory’s `manifest.json`. The manager opens on first installation; its toolbar button opens it again. Enter a session name and a full HTTP or HTTPS address, then choose **Open in a new container**.

The add-on is unsigned and developer-loaded. Firefox removes temporary add-ons when it exits. This is not a Mozilla Add-ons listing, a signed production extension, or a browser replacement. Keep ordinary Firefox security settings enabled.

## Session actions

| Action | Behavior |
| --- | --- |
| Open in a new container | Creates an independent native Firefox identity, saves the returned ID, then opens the website in that identity. |
| Reopen | Selects an existing tab in the retained container, or opens the saved launch address in that same container. |
| Open shared tab | Deliberately opens another tab in the same container. |
| Rename | Updates the native container’s name and the extension’s record. |
| Close tabs | Closes only tabs whose `cookieStoreId` matches the selected owned record; the container and its website data remain. |

There is no delete, global cleanup, cookie viewer, browsing-history collection, or automatic adoption of existing Firefox containers. A missing or disabled container produces an error; the extension does not substitute Default or silently create a replacement.

The retained address is the address entered at creation. The extension does not track later navigation. Different containers still use the same browser, device, and network connection. This prototype does not promise separate IP addresses, separate fingerprints, compatibility with any particular website, or reduced memory usage.

## Permissions and implementation

The manifest requests only `contextualIdentities`, `cookies`, and `storage`. Firefox requires `cookies` to create a tab with a chosen `cookieStoreId`; the extension does not call any `browser.cookies` API. It has no host permissions, content scripts, `tabs` permission, or page injection. Names and launch URLs are stored only in `browser.storage.local`, under `wutOwnedContainersV1`.

The background page serializes mutations. It accepts messages only from this extension’s manager page and accepts existing session IDs only from its own registry. It persists a new ID before navigation. A storage failure after native creation is surfaced without opening a tab; the named identity can then be inspected in Firefox’s own settings. Native deletion is intentionally absent.

Firefox 153 introduced dynamic supported-color and supported-icon APIs. This prototype calls both, rather than relying on a hardcoded list.

Primary API references, checked 2026-12-12:

- [Contextual identities](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/contextualIdentities)
- [Working with contextual identities](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Work_with_contextual_identities)
- [Supported colors](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/contextualIdentities/getSupportedColors)
- [Supported icons](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/contextualIdentities/getSupportedIcons)
- [Creating a tab with cookieStoreId](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/create)

## Controlled runtime verification

The executable harness is `tests/run_firefox.py`. It requires a passed `webdriver-toolchain-status.json` and its referenced qualification report. It creates a new owned profile, checks the effective security preferences, installs this actual temporary add-on, and serves a fixture on a randomly assigned loopback port. A non-forwarding proxy refuses other HTTP/HTTPS traffic. The fixture uses HTTP loopback’s secure-context treatment for service workers; it does not test HTTPS or certificate validation.

The cases cover 2, 4, and 8 independent containers on one exact origin; fixed cookie/localStorage/IndexedDB/Cache Storage keys; fresh challenged service-worker responses backed by worker IndexedDB and cache; tab-local sessionStorage; real server-issued synthetic authentication and server-revoked logout; explicit same-container sharing; Default and an unmanaged test-owned container; rename and close/reopen; and a second Firefox process using the same disposable profile with the temporary extension loaded again. Readback never registers a worker, creates a missing database/cache, or reseeds a marker.

The observed run on **2026-12-12, 15:09:05–15:09:28 UTC**, passed using official Firefox **162.0**, GeckoDriver **0.37.1**, and Selenium **4.55.0**. The three matrices created 14 native containers; all five durable stores and fresh worker challenges matched their individual markers after every container was seeded. Synthetic logout in A affected its deliberately shared sibling while B, Default, and an unmanaged test-owned control retained their logins. Default logout preserved B and the unmanaged control. Rename, close/reopen, rejection of unmanaged IDs, and rejection of unsafe URL schemes also passed. Deliberately duplicated and empty session record IDs produced an explicit invalid-registry error before any tab changed; the owned metadata was restored afterward.

After a clean Firefox quit and a second Firefox process using the same owned profile, the temporary add-on was loaded again with the same add-on ID. All 14 registry IDs, names, and launch addresses matched. Eight profiles then passed read-only five-store and challenged-worker checks without reseeding; B’s synthetic login persisted and A remained logged out. This proves the observed retained data and metadata behavior with reloading the developer add-on. It does not prove persistent signed-extension installation. The report records **1,159 individual assertions**, not 1,159 independent scenarios.

The initial qualified WebDriver configuration correctly rejected extension-page commands as privileged. The successful run used GeckoDriver’s explicit **`--allow-system-access`** opt-in, authorized only for the new disposable test process to automate our own extension page. It did not use a browser account or credential store. Both Firefox processes passed checks for certificate checking, signature enforcement, Fission, nonzero site-isolation strategy, and strict file-origin policy. The local proxy refused 28 background HTTP/HTTPS requests without forwarding. This development automation opt-in is not a product permission or a user-browser setting. See [Firefox Remote Agent security](https://source.firefox.dev/docs/remote/Security.html) and [the Firefox 153 extension-page access change](https://bugzilla.mozilla.org/show_bug.cgi?id=2048451).

Evidence is included alongside the harness in [`tests/evidence/firefox-162-2026-12-12/`](tests/evidence/firefox-162-2026-12-12/): a compact `summary.json`, complete `report.json`, and three reviewed screenshots. The report SHA-256 is `68e6c9d175cb6ec79bd8eb3ebca6e5c33873fea7bd52817a24eae6a7c7bf08cb`. The manager screenshots show legible controls and the first retained rows; all 14 records are verified by the report, not simultaneously visible in those screenshots. The owned-fixture screenshot shows all five marker values and the fresh worker response.

Example invocation with an explicit existing qualified toolchain and a new output directory:

```sh
/path/to/qualified/selenium-python tests/run_firefox.py \
  --toolchain /path/to/webdriver-toolchain-status.json \
  --output /path/to/new-owned-test-output
```

The output includes `report.json`, GeckoDriver logs, screenshots, and the disposable synthetic-data profile. Do not upload that entire profile. The report does not log authentication tokens or request Cookie headers. No user profile or public website is used.

## Package the prototype

`python3 tests/package_extension.py --output /path/to/output.zip` writes a deterministic unsigned ZIP containing only the five runtime files. It also writes a SHA-256 manifest beside the ZIP. The test harness, fixtures, screenshots, and disposable profile are excluded. Packaging does not sign, install, or publish anything.
