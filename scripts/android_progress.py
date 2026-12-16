"""Show live AndroidJUnitRunner counts without printing device content.

tee keeps the unmodified stream for parse-instrumentation.py. The normal
runner and evidence checks decide success, including after a failed pipe.
"""
import re
import sys


def progress(stream, emit):
    total = completed = passed = failed = skipped = 0
    group = None
    for line in stream:
        count = re.fullmatch(rb"INSTRUMENTATION_STATUS: numtests=([1-9][0-9]{0,5})", line.rstrip())
        if count and not total:
            total = int(count[1])
        name = re.fullmatch(rb"INSTRUMENTATION_STATUS: class=dev\.wut\.browser\.([a-zA-Z0-9]+DeviceTest)", line.rstrip())
        if name:
            group = name[1].decode("ascii")
        record = re.fullmatch(rb"INSTRUMENTATION_STATUS_CODE: (-?[0-9]+)", line.rstrip())
        if not record or not total:
            continue
        status = record[1]
        if status == b"1":
            emit(f"{completed * 100 // total:3}% · running {completed+1}/{total} · {group or 'Android'}")
        elif status in (b"0", b"-1", b"-2", b"-3", b"-4"):
            passed += status == b"0"
            failed += status in (b"-1", b"-2")
            skipped += status in (b"-3", b"-4")
            completed += 1
            emit(f"{completed * 100 // total:3}% · finished {completed}/{total} · "
                 f"{passed} passed, {skipped} skipped, {failed} failed")
        group = None


if __name__ == "__main__":
    progress(sys.stdin.buffer, lambda message: print(message, flush=True))
