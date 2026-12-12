# Backup viewport qualification — proposed protocol

Status: prepared for root source review; no layout run has started.

One separate layout-only harness uses the existing exact-allowlist prototype server. It runs Chromium, Firefox and WebKit/WPE serially, each with Thai and English at 375×812, 812×375, 768×1024 and 1024×768 CSS pixels: 24 cases total. These are desktop browser viewports, not physical iPhone/iPad/Safari or touch hardware qualifications.

Setup creates only two owned saved definitions to exercise a long unbroken label and Thai text. It prepares the real export UI so its download control is visible, then opens the actual native FileChooser and selects a real valid owned JSON file with a long filename. The current page computes and displays its 64-hex canonical data checksum. It does not click restore, download the export again, run a Worker or rerun the backend suite.

Each case uses actual viewport/language state, document.fonts.ready and real animation-frame layout readiness. It measures document/body horizontal scroll bounds and all eight interactive targets: language selector, library navigation link, export, prepared download, file input, restore, refresh and limits summary. Every visible ready target must be at least 44×44 CSS pixels and remain inside horizontal viewport bounds. Vertical page scrolling is allowed. No target is omitted, no epsilon is used and no stylesheet or browser API is overridden for sizing.

A retained native Document handle must remain identical after all viewport/language changes. The actual selected File object, filename, both displayed data checksums and prepared Blob URL must remain unchanged. performance.timeOrigin is recorded only as a diagnostic, never as document identity. Two optional Chromium screenshots provide visual inspection; no WebKit screenshot is used because of the previously observed Playwright style-injection issue.

The earlier functional report 282 remains immutable and bound to its older CSS. Before running, the harness compares all 24 prior source inputs and requires 23 unchanged files plus only the reviewed style.css change. Its own source and all 25 inputs are hashed before/after. This run qualifies the new CSS layout; it does not relabel earlier backend results as a new execution. The separate final CI will run the complete current candidate.

The obvious old inline library link lacked a declared 44-pixel hit area. That was a source-review finding, not an actual measurement on the previous CSS. Root added one narrow library-link rule before this first proposed layout qualification. Output folders must be fresh and report files use exclusive creation; any failure is retained for independent review before repair/retry.
