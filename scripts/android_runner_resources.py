#!/usr/bin/env python3
"""Read host resource context without collecting credentials or changing the runner.

These snapshots diagnose a slow emulator; they are not a performance benchmark,
a reason to skip tests, or a substitute for guest/app process measurements.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time


def read(path, limit=65536):
    try:
        with Path(path).open("r", encoding="utf-8") as source:
            value = source.read(limit + 1)
        if len(value) > limit:
            return {"status": "unavailable", "reason": "size_limit"}
        return {"status": "observed", "text": value.strip()}
    except (OSError, UnicodeError) as error:
        return {"status": "unavailable", "reason": type(error).__name__}


def cpu_identity():
    value = read("/proc/cpuinfo", 1048576)
    if value["status"] != "observed":
        return value
    # Only allowlisted hardware descriptors; no serials or complete cpuinfo dump.
    fields = {"vendor_id": set(), "model name": set(), "cpu family": set(), "model": set()}
    processors = 0
    virtualization = set()
    for line in value["text"].splitlines():
        key, separator, entry = line.partition(":")
        if not separator:
            continue
        key, entry = key.strip(), entry.strip()
        if key in fields:
            fields[key].add(entry)
        elif key == "processor":
            processors += 1
        elif key in {"flags", "Features"}:
            virtualization.update(set(entry.split()) & {"vmx", "svm", "hypervisor"})
    return {"status": "observed", "listedLogicalProcessors": processors,
            "descriptors": {key: sorted(entries) for key, entries in fields.items()},
            "virtualizationFlags": sorted(virtualization)}


def selected_rows(path, names):
    value = read(path)
    if value["status"] != "observed":
        return value
    rows = {}
    for line in value["text"].splitlines():
        tokens = line.split()
        if tokens and tokens[0].rstrip(":") in names:
            rows[tokens[0].rstrip(":")] = tokens[1:]
    return {"status": "observed", "rows": rows}


def collect():
    started = time.monotonic_ns()
    try:
        affinity = {"status": "observed", "logicalCpuCount": len(os.sched_getaffinity(0))}
    except (AttributeError, OSError) as error:
        affinity = {"status": "unavailable", "reason": type(error).__name__}
    result = {
        "schema": 1,
        "scope": "Read-only host runner context; not guest CPU, game FPS, or a benchmark",
        "timestampUTC": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "monotonicNs": started,
        "collectorSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "logicalCpuCount": os.cpu_count(),
        "affinity": affinity,
        "cpuIdentity": cpu_identity(),
        "cpuCounterUnits": "Kernel ticks; use before/after deltas, not cumulative values as percentages",
        "cpuCounters": selected_rows("/proc/stat", {"cpu"}),
        "uptime": read("/proc/uptime"),
        "loadAverage": read("/proc/loadavg"),
        "memory": selected_rows("/proc/meminfo", {
            "MemTotal", "MemAvailable", "MemFree", "SwapTotal", "SwapFree", "Dirty", "Writeback"}),
        "pressure": {kind: read("/proc/pressure/" + kind) for kind in ("cpu", "memory", "io")},
        "cgroupScope": "Visible conventional cgroup mount files; missing files do not establish an unlimited quota",
        "cgroup": {name: read(path) for name, path in {
            "v2CpuMax": "/sys/fs/cgroup/cpu.max",
            "v2CpuStat": "/sys/fs/cgroup/cpu.stat",
            "v2MemoryMax": "/sys/fs/cgroup/memory.max",
            "v2MemoryCurrent": "/sys/fs/cgroup/memory.current",
            "v1CpuQuotaUs": "/sys/fs/cgroup/cpu/cpu.cfs_quota_us",
            "v1CpuPeriodUs": "/sys/fs/cgroup/cpu/cpu.cfs_period_us",
        }.items()},
        "kvmDevice": {"exists": Path("/dev/kvm").exists(),
                      "readWriteAccessible": os.access("/dev/kvm", os.R_OK | os.W_OK)},
    }
    result["collectionElapsedMs"] = (time.monotonic_ns() - started) / 1000000
    return result


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: android_runner_resources.py OUTPUT_JSON")
    output = Path(sys.argv[1])
    output.parent.mkdir(parents=True, exist_ok=True)
    value = json.dumps(collect(), indent=2) + "\n"
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent,
                                         prefix=output.name + ".", delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(value)
        temporary.replace(output)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
