# Native preparation timer observation — focused test-only repair

The original main experimental CI 49029707300 Firefox report remains FAILED. Its unchanged browser readings were PREPARING 1360 ms and FAILED 3359 ms. The original test compared that 1999 ms difference against a 2000 ms lower bound. It did not record the native timer scheduling/callback, so the raw report does not establish a physical early expiry or a specific internal Firefox cause.

Only `web/experiments/runtime-coordinator/test-browser.mjs` changed. Product coordinator, adapter, Worker, package bytes and all 54 built Web 0.2.1 files remain byte-identical to the already qualified f1 distribution. No product policy, delay, callback arguments/receiver, clock, security header or timeout was changed.

The passive witness delegates to the original native setTimeout, clearTimeout and already observed native Worker termination methods. It records the requested 2000 ms, returned native ID, exact instance/generation, actual callback entry/exit, termination and state transition order. Native IDs may legitimately be reused after clearing; request sequence and generation identify each operation. The held HTTP response, actual failed state/error, absence of prepared/start/result messages for held work, one termination per native Worker, actual successor output and late-response preservation gates remain required.

Unmodified performance.now readings remain diagnostics. A separate process.hrtime.bigint interval covers enqueue transport through settled observation, including preparation, successor execution and observation queueing. It is independently required to reach 2000 ms, but is explicitly not an exact browser-internal timer measurement. No epsilon, fake clock, automatic retry or extra asynchronous waiting was introduced.

Six Node-only mutated witness inputs per engine verify that the validator rejects changed delays, wrong generations, missing native callbacks, a failure-before-callback trace, termination outside the callback and a successor deadline that fired. These are synthetic validator checks, never browser inputs and never actual runtime failures.

## Primary specification context

- [W3C High Resolution Time](https://w3c.github.io/hr-time/#dfn-coarsen-time) permits implementation-defined coarsening and jitter of exposed timestamps. It does not make a subtracted JavaScript reading an exact measurement of an internal scheduling interval.
- [WHATWG HTML timers](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers) specifies native timeout scheduling and callback tasks. The test now observes the requested native operation and its causal callback/state sequence rather than inferring that contract solely from the exposed clock subtraction.

These specifications explain the invalid precision premise; they do not prove which internal Firefox mechanism produced the historical 1999 ms value.

## Actual local qualification

One focused all-engine invocation finished successfully at 04:49:08–04:49:21 Bangkok on 13 December 2026. Total 628 reported assertions = 205 per engine plus 13 unchanged-source checks. The total includes 18 explicitly labelled synthetic validator-negative checks. Chromium 151, Firefox 153 and Playwright WebKit/WPE 26.5 are automated desktop engines; none is physical iPhone/iPad/Safari qualification.

All engines recorded the requested native callback, real termination, failed transition and timer clear in order, then an actual successful successor whose timer was cleared without firing. No page errors, off-origin requests or non-GET requests were recorded. Node overall intervals were 2043.529334 / 2056.602971 / 2178.007409 ms; raw browser intervals were 2002.5 / 2004 / 2015 ms. The historical 1999 ms observation was not reproduced or relabelled as passed.

Original failed log/archive preservation remains in `/workspace/shared/wut-lab-main-2d9dabc-evidence.zip`; this bundle retains the exact original failing report plus the new raw report, source pins and patch. Fresh remote CI is still required. Production HTTP297 and earlier Preview303 are separate qualifications of unchanged f1 bytes and do not turn the currently failed experimental main gate into success.
