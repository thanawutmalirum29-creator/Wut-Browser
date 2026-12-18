"""Local owner limits. Never modify Android scheduling or thermal controls."""

import json
from dataclasses import asdict, dataclass

from performance import counters
from runtime import HEIGHTS, RATES, execute


@dataclass(frozen=True)
class Budget:
    displays: int | None = None
    height: int = max(HEIGHTS)
    fps: int = max(RATES)
    reserveMiB: int = 0
    zramMiB: int = 0

    def __post_init__(self):
        if any(type(x) is not int for x in asdict(self).values() if x is not None):
            raise ValueError("Use integer limits")
        if (
            self.height not in HEIGHTS or self.fps not in RATES
            or self.displays is not None and self.displays < 1
            or self.reserveMiB is None or self.zramMiB is None
            or min(self.reserveMiB, self.zramMiB) < 0
        ):
            raise ValueError("Invalid Android host limits")

    def quality(self, height, fps, metrics):
        height, fps = min(self.height, height), min(self.fps, fps)
        if (self.reserveMiB and metrics.get("freeKiB") is not None
                and metrics["freeKiB"] < self.reserveMiB * 1024) or (
            self.zramMiB and metrics.get("zramBytes", 0) >= self.zramMiB * 1048576
        ) or metrics.get("gpu", 0) >= 95:
            return min(height, 240), min(fps, 5)
        return height, fps


def read_budgets(path, catalog):
    hosts = {s.host for s in catalog.slots().values()}
    values = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(values, dict) or not values.keys() <= hosts:
        raise ValueError("Expected limits keyed by approved host names")
    return {key: Budget(**settings) for key, settings in values.items()}


class Admission:
    def __init__(self, limits):
        self.limits = limits
        self.opening = set()

    async def start(self, inst, live, authorized):
        # Reserve synchronously before any ADB await. Two receivers can open
        # different profiles on the same Android at once.
        slot = inst.slot
        limit = self.limits.get(slot.host)
        if inst in self.opening:
            raise ValueError("Already opening")
        if limit and limit.displays:
            occupied = sum(
                1 for other in live.values()
                if other is not inst and other.slot.serial == slot.serial
                and (other in self.opening or other.status in (
                    "starting", "running", "hidden", "unresponsive"
                ))
            )
            if occupied >= limit.displays:
                raise ValueError("Host display limit reached")
        self.opening.add(inst)
        try:
            if limit and limit.reserveMiB:
                raw = await execute(
                    "adb", "-s", slot.serial, "shell", "cat", "/proc/meminfo", timeout=5
                )
                free = counters(raw.decode(), None)[0]["freeKiB"]
                if free is None or free < limit.reserveMiB * 1024:
                    raise ValueError("Insufficient or unknown host memory")
            if not authorized():
                raise PermissionError
            await inst.start()
        finally:
            self.opening.discard(inst)
