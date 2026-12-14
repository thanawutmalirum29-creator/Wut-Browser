# Why the API 37 canonical run exhausted its time budget

The instrumented suite in [run 49393004573](https://github.com/thanawutmalirum29-creator/Wut-Browser/actions/runs/49393004573) timed out after 1,200 seconds with exit 124. It recorded 32 passes, one incomplete method and no runner completion. No canonical upgrade phases ran. These findings preserve that failure and add an equal-APK comparison to the [prior comparison](../canonical-runner-observation-20261215/README.md).

| Measured interval | Previous canonical e7a59af | Failed canonical bc3960a | Isolated lanes bc3960a |
| --- | ---: | ---: | ---: |
| Emulator boot, seconds | 39.747 | 57.201 | 40.682–47.858 |
| First six Adaptive methods in identical order, seconds | 136.569 | 239.609 | 125.685 |
| HWUI long-frame messages over those six | 23 | 66 | 19 |
| Matched 32 completed pass windows, summed seconds | 707.189 | 1,179.292 | 829.069 |
| HWUI long-frame messages over the 32 | 83 | 387 | 117 |
| Localization method, seconds | 155.802 | 258.052 | 162.399 |
| Five 100-step swipe to next hierarchy dump intervals, summed seconds | 99.101 | 149.367 | 92.203 |

## Interpretation

- All five isolated jobs used the same app APK, test APK, output metadata, tested merge, emulator version, system image metadata and WebView provider as the failed canonical job. The controls shard started with the same six methods in the same order. The first one took 27.658 seconds in canonical versus 12.374 in isolation, before the later deletion and localization scenarios. The emulator also booted more slowly before running tests. This establishes a substantial runtime difference with identical product and fixture bytes. The original runners did not record host CPU, throttling or resource pressure, so the data cannot isolate physical runner capacity from guest scheduling, rendering cost or other runtime variation.
- The old synchronous 100-step swipes occupy roughly 58% of canonical Localization time. Each interval starts at UiDevice's swipe log and ends at the next hierarchy dump on the same thread. It bounds more than the native injection itself. The five intervals account for 50.266 seconds of the 472.103-second difference across the 32 matched methods versus e7a59af. They cannot explain the entire timeout. Checkpoint 105db51 reduced synchronous crossings while retaining pointer motion time and rendered content assertions. Check its injection and settlement evidence separately.
- HWUI messages count Android's logged long frames in the instrumented PID inside the selected TestRunner windows. They do not directly measure FPS, GPU duration, thermal state or time spent exclusively by app code. Counts can be affected by log throttling and window length.
- The 32 isolated durations span five jobs, each with its own startup and process history. Their sum describes matched work and cannot qualify the missing canonical suite. Some isolated methods were slower. The failed canonical result excludes all completions observed only in logcat after the instrumentation cutoff.

## Reproduction

[inputs.json](inputs.json) retains the immutable archive IDs, GitHub SHA-256 digests, sizes, head SHAs, run and job IDs and selected original job log lines. Download each original ZIP from the repository Actions API as `<id>.zip` in an isolated directory. Use `python3 compare.py /path/to/zips > /tmp/api37-comparison.json` from this directory, then `cmp result.json /tmp/api37-comparison.json`. The script checks archive sizes, digests and CRCs, validates matching sources and app inputs, filters passes using the original XML, and pairs TestRunner log timestamps. It reads ZIP members directly without unpacking or executing them. [result.json](result.json) preserves the full per-method table. These are diagnostic observations only. No acceptance check, test inventory or timeout was changed.
