"""Sample slowly. Missing device counters stay unknown. Never change system policy."""

import asyncio
import json
import re
import time

from runtime import ROOT, digest, execute

SAMPLE = """cat /proc/meminfo /proc/stat /proc/pressure/memory 2>/dev/null
dumpsys battery | grep temperature
ps -A -o UID,PID,NAME
"""


def root_path(serial):
    return ROOT / "private" / (digest(serial) + ".json")


def root_sample(values):
    # Never merge arbitrary JSON keys into public instance state.
    if not isinstance(values, dict):
        return {}
    return {
        key: value
        for key, limit in (("zramBytes", 2**53 - 1), ("gpu", 100))
        if type(value := values.get(key)) is int and 0 <= value <= limit
    }


def counters(text, previous):
    def field(name):
        match = re.search(r"(?m)^\s*" + name + r":\s+(\d+)", text)
        return int(match[1]) if match else None

    data = dict(ramKiB=field("MemTotal"), freeKiB=field("MemAvailable"))
    temp = field("temperature")
    if temp is not None:
        data["batteryC"] = temp / 10
    psi = re.search(r"some avg10=([0-9.]+)", text)
    if psi:
        data["psi"] = float(psi[1])
    cpu = re.search(r"(?m)^cpu\s+([\d ]+)", text)
    current = None
    if cpu:
        ticks = list(map(int, cpu[1].split()))
        current = (sum(ticks[:8]), sum(ticks[3:5]))
        if previous and current[0] > previous[0]:
            data["cpu"] = round(
                100 * (1 - (current[1] - previous[1]) / (current[0] - previous[0])), 1
            )
    return data, current


async def monitor(serial, instances):
    previous = None
    while True:
        try:
            targets = [i for i in instances.values() if i.slot.serial == serial]
            text = (
                await execute("adb", "-s", serial, "shell", SAMPLE, timeout=15)
            ).decode(errors="replace")
            data, previous = counters(text, previous)
            path = root_path(serial)
            try:
                if 0 <= time.time() - path.stat().st_mtime <= 45:
                    data.update(root_sample(json.loads(path.read_text())))
            except (OSError, ValueError):
                pass  # Missing root metrics must not suppress ordinary ADB samples.
            for inst in targets:
                thermal = inst.metrics.get("thermal")
                inst.metrics = dict(
                    **data,
                    thermal=thermal,
                    pressure=(thermal or 0) >= 3
                    or data.get("psi", 0) > 10
                    or data.get("cpu", 0) > 94,
                )
                if inst.status not in ("hidden", "running"):
                    continue
                pids = re.findall(
                    r"(?m)^\s*"
                    + str(inst.slot.uid)
                    + r"\s+(\d+)\s+"
                    + re.escape(inst.slot.package)
                    + r"(?::\S+)?\s*$",
                    text,
                )
                pss = []
                for pid in pids:
                    dump = await execute(
                        "adb",
                        "-s",
                        serial,
                        "shell",
                        "dumpsys",
                        "meminfo",
                        "--local",
                        pid,
                        timeout=10,
                    )
                    value = re.search(rb"TOTAL(?: PSS:)?\s+(\d+)", dump)
                    if value:
                        pss.append(int(value[1]))
                if pss:
                    inst.metrics["pssKiB"] = sum(pss)
        except (OSError, ValueError, RuntimeError, TimeoutError):
            for inst in targets:
                inst.metrics = {"unavailable": True}
        await asyncio.sleep(30)
