# Historical prototype evidence

The `browser-report.json`, `manifest.json`, `peer-review-web-qa.json` and screenshot in this directory are the unchanged **644-assertion prototype qualification** from local `305079c` / public `0e61252`.

The Web 0.2.1 integration changes the Thai/English `limits` and `footer` text in `../main.mjs`. Its old SHA-256 is `a76ea2e227f232ff52b49a1d5f646d12f502090d4815ec8f1d011fc064028a1c`; the integrated wording SHA-256 is `130cc150fc30cd3cead4e8db7a9a88189f76021514629fca3c427d3078814477`.

An actual 24-case viewport qualification then found native clickable disclosure summaries only 19–25 CSS pixels tall. Integration adds exactly `summary{min-height:44px;padding:10px 0;cursor:pointer}` to `../style.css`. The historical style SHA-256 is `50a55541f9b9e77e6adbde021d0e793edce8b758b63fbc1ebb18ef2a426a17ac`; the corrected style SHA-256 is `e4d3e7d76a1a0370159d7abf1a64044b61d53fb75b106301392b4ce662b0639a`. Native disclosure markers and keyboard behavior remain; no script/runtime logic changed.

The old report and manifest intentionally retain their original source hashes. They do not qualify either changed file or the built Launcher/PWA integration. The earlier local Library 209×3 run tested the text change before this CSS correction; it is not evidence that the new CSS passed that suite.

See [the integration scope and current qualification](../../../docs/LOCAL_RUNTIME_LAB.md). New source/browser evidence remains separate. The other **14 files** of the explicit production closure remain byte-exact to the original qualification. Runtime logic and pinned package bytes are unchanged.
