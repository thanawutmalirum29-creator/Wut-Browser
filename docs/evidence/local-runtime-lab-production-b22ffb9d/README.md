# Production f997 / Cloudflare b22ffb9d — combined evidence

This bundle records an honest two-attempt HTTP qualification. The original request sequence verified all 53 primary resources and seven security/cache-header checks against the verified 54-file f1 main artifact, then timed out on the first immutable URL at the original 20-second deadline. That report remains **FAILED (286 assertions)**.

A separate approved continuation requested only the three unanswered immutable URLs. Each actually returned HTTP 200 with the exact expected length and SHA-256. The 54 CI files were rehashed before and after. It made zero repeat requests to the primary origin and did not repeat the earlier 303 browser assertions. This combined evidence does not turn the original run into a single-run pass.

An initial continuation preflight rejected two `expectedToken` cache-header rows because the new script incorrectly treated all rows as `expected` equality rows. It issued **zero HTTP requests**. The original script and failed-preflight receipt remain here. The corrected script checks five exact security-header expectations and two explicitly named no-cache tokens; no response requirement, TLS validation or timeout was relaxed.

Upstream actual main Web CI and experimental CI receipts establish nine passing jobs and source/artifact provenance. The root-observed Cloudflare receipt establishes deployment source. HTTP byte equality alone is not a source-metadata proof.

Formal release remains subject to independent per-version long-duration gates. No physical Safari/iOS, new browser, account-login, offline, migration or duration claim is made here. All files are explicitly allowlisted; no browser profile, trust database, cookie or credential is included.
