# Backup viewport qualification — final touch-target CSS

First actual focused run passed on 13 December 2026, 05:14:05.593–05:14:11.266 Asia/Bangkok. The raw report is [viewport-895-report.json](viewport-895-report.json); [QUALIFICATION.json](QUALIFICATION.json) maps exact source hashes, scope and counts.

- **24 cases:** Thai and English × 375×812, 812×375, 768×1024 and 1024×768 CSS viewports × actual Chromium 151, Firefox 153 and Playwright WebKit/WPE 26.5.
- **895 assertions:** 290 per engine plus 25 unchanged-source checks. Repeated geometry checks are not separate product features.
- Two actual saved owned definitions, a real native FileChooser with a long UTF-8 filename, a prepared Blob download link and the actual 64-hex canonical-data checksum stay intact. No restore is clicked in this layout-only run.
- Eight controls per case have at least a 44×44 CSS-pixel rectangle and stay within the horizontal viewport. Root/body horizontal overflow is zero in every case; native Document and selected File object identity remain exact through resize and language changes.
- No page/console error, console warning, off-origin request, non-GET request or runtime Worker event was observed.

Root changed one `style.css` rule for the library link after a source review identified the absent 44-pixel target. This was a source finding, not a measured pre-fix failure. Current CSS SHA-256 is `ea316c84beb906d81ef6c55546123ef71f1472e40e5e63cca4a3ecd9e405204f`; historical CSS was `4caa0fc601b08a0ec24a79598b9cef15404c1b382b291b2a6f902bee0f35376e`.

Of the 24 inputs in the earlier functional 282 report, 23 remain byte-identical and only that CSS changed. Original host 67, Backup 282 and Library 644 raw reports remain unchanged in [the separate functional evidence folder](../evidence/). This new run qualifies final layout CSS; it does not relabel the earlier functional reports as having run with that CSS. Isolated CI will run the complete final candidate.

[Thai narrow view](chromium-th-375x812.png) and [English wide view](chromium-en-1024x768.png) are actual Chromium screenshots. Native filename truncation stays inside the control; checksums and long saved labels wrap. No WebKit screenshot was taken. The three selected JSON files contain only generated owned test definitions and synthetic notes, not account data.

Desktop viewport automation is **not** physical Safari, iPhone, iPad, installed PWA or touch-hardware testing. This does not establish offline/migration, continuous game/runtime, OS memory pressure or benchmark results.
