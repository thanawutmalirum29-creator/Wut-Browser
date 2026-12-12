# Production rebind for the already qualified f1 Lab

This is a **prepared, not executed** HTTP/file-only check. Run only after the release owner supplies the actual successful main CI artifact/receipt and an observed successful Cloudflare Production deployment. It never launches a browser or counts the earlier 303 functional assertions as new work.

Inputs:

- `--ci-dist`: the independently verified exact-main artifact's extracted `dist/`.
- `--ci-receipt`: Native's final `all-artifacts-verified.json` for that main source (five successful Web jobs, verified artifact digests and at least the current 37 raw suite reports).
- `--deployment-proof`: the normalized root-observed metadata below, referencing an existing byte-hashed Dashboard/build/source observation file.
- `--output`: a new evidence directory, outside the distribution.

The actual main CI's 54-file inventory must be byte-identical to the earlier `aa3ae431` Preview receipt `dd359914…` before any HTTP request. It then requests all 53 primary canonical resource URLs under strict HTTPS and compares lengths/hashes, five root/Lab security headers, two revalidation policies and WASM MIME. It also checks the actual immutable deployment's root document, manifest and worker. Evidence uses an explicit safe header allowlist and contains no browser profiles or credentials.

The normalized deployment proof has these required fields, with **actual values only**:

```json
{
  "status": "success",
  "environment": "Production",
  "branch": "main",
  "head": "the actual full main commit from the observation and CI receipt",
  "deploymentId": "the actual Cloudflare deployment UUID",
  "primaryUrl": "https://wut-browser-web.pages.dev/",
  "immutableUrl": "the actual immutable HTTPS deployment URL",
  "observedBy": "root",
  "observedEvidence": {
    "path": "absolute path to the existing actual observation receipt",
    "sha256": "its actual 64-character SHA-256"
  }
}
```

This schema illustration is intentionally not a runnable deployment record. Commit/URL/receipt guards reject placeholders or unverified pending states before any HTTP action. The source-to-deployment claim comes from the separate actual root observation and Native CI verification; matching static bytes alone does not establish that metadata.

If the current main distribution differs from f1, this rebind fails. Preserve that report and evaluate the actual source/functional change before deciding which further tests are necessary. Do not rewrite the earlier Preview report, relax its exact byte identity, or claim a new browser/physical-iOS/upgrade/duration pass.
