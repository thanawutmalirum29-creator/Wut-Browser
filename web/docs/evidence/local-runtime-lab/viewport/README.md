# Automated viewport qualification

Current built shell: `f1a18ac265fb3e88b4ef7626`. Actual Linux Chromium, Firefox and WebKit/WPE each ran eight layout cases: Thai/English at375×812,812×375,768×1024 and1024×768. This is **not physical Safari, iPhone/iPad, real orientation changes or hardware performance evidence**.

The standalone probe loads the built distribution with its real headers, creates a live paused Orbit Worker, installs and runs two owned Hello definitions, expands their actual result panels, and keeps unsaved label/note drafts. Native Documents, Worker creation/termination observations, instance IDs and drafts must remain unchanged during actual viewport resizing and language changes.

Each case reads real DOM geometry. Parent and Lab `scrollWidth` must not exceed `clientWidth`; visible buttons, text inputs, selects, textareas and native disclosure summaries must be at least44CSSpx high and remain within the horizontal viewport. The probe never injects CSS or overrides browser geometry APIs. Chromium screenshots are optional visual evidence; WPE screenshots are deliberately not used because its automation screenshot preparation can inject styles that conflict with the product CSP. No CSP restriction is disabled.

## Results and preserved failure

- `failed-2f-report.json`: previous frozen shell `2f852f0a6806a958158f4b65`, failed24-case run. No horizontal overflow/offscreen controls or retained-state failure; 70 native summary observations were19–25px tall. The raw failure remains unchanged.
- `qualified-f1-report.json`: current frozen shell, **309 checks passed, 24 cases**. Every measured interactive control reaches44px, with no horizontal overflow or lost Documents/drafts/Workers.
- The only source correction is one rule in the reused `runtime-library/style.css`: `summary{min-height:44px;padding:10px 0;cursor:pointer}`. No runtime logic, native summary marker or keyboard handler was replaced.

## Reproduction

Use the project's pinned Playwright installation and actual installed engines. Build first. Choose an empty evidence directory outside the web source. This probe intentionally runs all three engines and is not a single-engine CI shard.

```sh
WUT_LAB_VIEWPORT_BUILD=f1a18ac265fb3e88b4ef7626 \
WUT_LAB_VIEWPORT_DIST=/absolute/path/to/frozen/web/dist \
WUT_LAB_VIEWPORT_EVIDENCE=/absolute/path/to/new-empty-evidence \
node web/docs/evidence/local-runtime-lab/viewport/probe.mjs
```

The local environment used the previously qualified explicit WPE `pw_run.sh` through `WUT_TEST_WEBKIT_EXECUTABLE`; no new dependency or security flags were introduced. The report includes exact source hashes, all54 distribution hashes, browser versions, raw geometry, preserved-state checks and start/finish times. Passing this local probe does not replace final Web CI, experimental CI or immutable Preview verification.
