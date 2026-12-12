#!/usr/bin/env python3
"""Read-only adb evidence collector. Attribute renderers only through live service bindings.

No renderer is attributed merely because its process name mentions WebView. Unsupported or
unparseable process associations stay unavailable, with the raw dumps retained for review.
CPU deltas use readable /proc process counters and the device's measured CLK_TCK value.
The separate dumpsys value retains its own (sometimes stale) Android measurement window.
"""
import argparse
import json
import re
import signal
import subprocess
import time
from pathlib import Path

PACKAGE = "dev.wut.browser"
stopping = False


def stop(_signal, _frame):
    global stopping
    stopping = True


def adb(*args):
    try:
        result = subprocess.run(["adb", "shell", *args], capture_output=True, text=True, timeout=10)
        return result.stdout, result.stderr, result.returncode
    except subprocess.TimeoutExpired:
        return "", "adb command timed out after 10 seconds", -1


def verified_renderers(services, main_pid):
    """Require a service's actual app PID AND a binding from this exact client process."""
    found = {}
    blocks = re.split(r"(?m)^\s*\* ServiceRecord\{", services)
    for block in blocks[1:]:
        client = re.search(r"Client AppBindRecord\{[^\n]*\bProcessRecord\{[^\n]*\b" +
                           re.escape(str(main_pid)) + r":" + re.escape(PACKAGE) + r"/", block)
        process = re.search(r"(?m)^\s*app=ProcessRecord\{\S+\s+(\d+):([^/\s}]+)/", block)
        if not client or not process:
            continue
        pid, name = int(process[1]), process[2]
        if "sandboxed_process" not in name or pid == main_pid:
            continue
        found[pid] = name
    return found


def cpu_values(raw):
    result = {}
    for percent, pid, name in re.findall(r"(?m)^\s*([0-9.]+)%\s+(\d+)/(.+?):\s+", raw):
        result[int(pid)] = {"processName": name, "percent": float(percent)}
    return result


def proc_counters(raw, expected_pid):
    end = raw.rfind(")")
    if end < 0 or raw.partition("(")[0].strip() != str(expected_pid):
        return None
    fields = raw[end + 1:].split()
    if len(fields) < 20:
        return None
    try:
        return {"cpuTicks": int(fields[11]) + int(fields[12]), "startTicks": int(fields[19])}
    except ValueError:
        return None


def capture(out, index, previous, clock_ticks):
    folder = out / f"sample-{index:04d}"
    folder.mkdir(parents=True, exist_ok=True)
    pid_text, pid_error, _ = adb("pidof", PACKAGE)
    record = {"timestampEpochMs": int(time.time() * 1000), "sampleIndex": index,
              "main": None, "renderers": [], "rendererAttribution": "unavailable",
              "scope": "App main process and only renderers with a verified live service binding; not per-tab or game-only usage"}
    if not pid_text.strip().isdigit():
        record["unavailableReason"] = "No single live app main-process PID was observed"
        (folder / "pidof.txt").write_text(pid_text + pid_error)
        return record
    main_pid = int(pid_text.strip())
    processes, err, code = adb("ps", "-A", "-o", "PID,NAME")
    (folder / "process-list.txt").write_text(processes + err)
    names = {int(pid): name for pid, name in re.findall(r"(?m)^\s*(\d+)\s+(\S+)\s*$", processes)}
    if code or names.get(main_pid) != PACKAGE:
        record["unavailableReason"] = "Process-list identity did not verify the reported app PID"
        return record
    services, err, code = adb("dumpsys", "activity", "services")
    (folder / "service-bindings.txt").write_text(services + err)
    candidates = verified_renderers(services, main_pid) if code == 0 else {}
    renderers = {pid: name for pid, name in candidates.items() if names.get(pid) == name}
    cpu, err, _ = adb("dumpsys", "cpuinfo")
    (folder / "cpuinfo.txt").write_text(cpu + err)
    cpu_by_pid = cpu_values(cpu)
    record["cpuMeasurementWindow"] = next((line for line in cpu.splitlines() if "CPU usage from" in line), None)
    for pid, name in [(main_pid, PACKAGE), *renderers.items()]:
        if stopping:
            break
        raw, err, status = adb("dumpsys", "meminfo", str(pid))
        (folder / f"meminfo-{pid}.txt").write_text(raw + err)
        # Verify the target again within meminfo; do not attribute a recycled PID.
        identity = re.search(r"\*\* MEMINFO in pid (\d+) \[([^]]+)\] \*\*", raw)
        valid = status == 0 and identity is not None and int(identity[1]) == pid and identity[2] == name
        pss = re.search(r"(?m)^\s*TOTAL PSS:\s*(\d+)", raw) if valid else None
        cpu_sample = cpu_by_pid.get(pid)
        item = {"pid": pid, "processName": name, "pssKb": int(pss[1]) if pss else None,
                "cpuPercentDumpsys": cpu_sample["percent"] if cpu_sample and cpu_sample["processName"] == name else None,
                "memoryIdentityVerified": valid}
        before_read = time.monotonic()
        stat, stat_error, stat_status = adb("cat", f"/proc/{pid}/stat")
        after_read = time.monotonic()
        (folder / f"proc-stat-{pid}.txt").write_text(stat + stat_error)
        counters = proc_counters(stat, pid) if stat_status == 0 and valid else None
        item["cpuPercentOneCoreFromProc"] = None
        if counters and clock_ticks:
            observed_at = (before_read + after_read) / 2
            key = (pid, name, counters["startTicks"])
            prior = previous.get(key)
            item["cpuCounterTicks"] = counters["cpuTicks"]
            item["processStartTicks"] = counters["startTicks"]
            item["clockTicksPerSecond"] = clock_ticks
            item["counterReadLatencyMs"] = (after_read - before_read) * 1000
            if prior:
                delta = counters["cpuTicks"] - prior["cpuTicks"]
                elapsed = observed_at - prior["at"]
                if delta >= 0 and elapsed > 0:
                    item["cpuDeltaTicks"] = delta
                    item["cpuIntervalMs"] = elapsed * 1000
                    item["cpuPercentOneCoreFromProc"] = delta * 100.0 / clock_ticks / elapsed
            previous[key] = {"cpuTicks": counters["cpuTicks"], "at": observed_at}
        elif not counters:
            item["procCpuUnavailableReason"] = "Process stat could not be read or identity was not verified"
        else:
            item["procCpuUnavailableReason"] = "Device CLK_TCK was unavailable; no tick rate assumed"
        if pid == main_pid:
            record["main"] = item
        else:
            item["associationProof"] = "ServiceRecord app PID and Client AppBindRecord of exact main PID; names checked against ps"
            record["renderers"].append(item)
    if record["renderers"]:
        record["rendererAttribution"] = "verified-service-bindings"
    else:
        record["rendererUnavailableReason"] = "No renderer binding could be verified from the available dumpsys format; no renderer totals inferred"
    return record


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--interval-seconds", type=float, default=10)
    parser.add_argument("--samples", type=int, default=0, help="0 continues until SIGTERM/SIGINT")
    args = parser.parse_args()
    if args.interval_seconds < 5 or args.samples < 0:
        parser.error("Use an interval of at least 5 seconds and a nonnegative sample count")
    args.out.mkdir(parents=True, exist_ok=True)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    clock_raw, clock_error, clock_status = adb("getconf", "CLK_TCK")
    (args.out / "device-clock-ticks.txt").write_text(clock_raw + clock_error)
    clock_ticks = int(clock_raw.strip()) if clock_status == 0 and clock_raw.strip().isdigit() and int(clock_raw.strip()) > 0 else None
    previous = {}
    index = 0
    with (args.out / "samples.jsonl").open("w") as stream:
        while not stopping and (args.samples == 0 or index < args.samples):
            started = time.monotonic()
            stream.write(json.dumps(capture(args.out, index, previous, clock_ticks)) + "\n")
            stream.flush()
            index += 1
            while not stopping and time.monotonic() - started < args.interval_seconds:
                time.sleep(.2)


if __name__ == "__main__":
    main()
