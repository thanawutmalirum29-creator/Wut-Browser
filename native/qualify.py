"""Opt-in instrumented Android check. Can target only the disposable Wut Counter."""

import argparse
import asyncio
import hashlib
import json
import statistics
import time
import xml.etree.ElementTree as xml

import av

from performance import monitor
from runtime import ROOT, AndroidRuntime, Instance, execute, provision

FIXTURE = "dev.wut.fixture"


async def wait_for(predicate, timeout=180):
    async with asyncio.timeout(timeout):
        while not predicate():
            await asyncio.sleep(0.2)


async def read(instance):
    s = instance.slot
    raw = await execute(
        "adb",
        "-s",
        s.serial,
        "shell",
        "run-as",
        FIXTURE,
        "--user",
        str(s.user),
        "cat",
        "shared_prefs/probe.xml",
        timeout=90,
    )
    return {
        e.attrib["name"]: e.text if e.tag == "string" else int(e.attrib["value"])
        for e in xml.fromstring(raw)
    }


class Capture:
    def __init__(self, instance):
        self.instance = instance
        self.frames = 0
        self.size = 0
        self.gaps = 0
        self.last = None
        self.latency = []
        self.disconnected = False

    def blank(self):
        self.size = 0

    async def close(self):
        self.disconnected = True
        self.instance.viewer = None

    def frame(self, meta, data):
        now = time.monotonic()
        if self.last and now - self.last > 5:
            self.gaps += 1
        self.last = now
        self.frames += 1
        if not self.size or self.size != self.request:
            decoder = av.CodecContext.create("mjpeg", "r")
            self.size = decoder.decode(av.Packet(data))[0].height

    def watch(self, height):
        self.request = height
        self.instance.viewer = self
        self.instance.write("video", height=height, fps=5, hardware=False)

    async def sample(self):
        before = time.monotonic()
        result = await read(self.instance)
        self.latency.append(round(1000 * (time.monotonic() - before)))
        return result


async def setup(target):
    serial, user = target.rsplit(":", 1)
    args = argparse.Namespace(
        host=serial,
        serial=serial,
        user=int(user),
        package=FIXTURE,
        vm="",
        width=240,
        height=480,
        density=120,
    )
    return Instance(await provision(args), AndroidRuntime())


async def qualify(instances, minutes):
    async def ping():
        while True:
            for inst in instances:
                inst.tick()
            await asyncio.sleep(1)

    workers = [asyncio.create_task(ping())]
    live = dict(enumerate(instances))
    for serial in set(i.slot.serial for i in instances):
        workers.append(asyncio.create_task(monitor(serial, live)))
    try:
        await asyncio.gather(*(i.start() for i in instances))
        await wait_for(lambda: all(i.visible for i in instances))
        videos = [Capture(i) for i in instances]
        for v in videos:
            v.watch(240)
        await wait_for(lambda: all(v.size == 240 for v in videos))

        async def sample():
            return await asyncio.gather(*(v.sample() for v in videos))

        before = await sample()
        assert len({r["marker"] for r in before}) == len(instances), (
            "duplicate app storage"
        )
        first = instances[0]
        # This is test instrumentation for dev.wut.fixture only, never a game.
        for index in (0, 1):
            first.write("event", kind="down", pointer=index, x=0.3 + index * 0.3, y=0.5)
        first.write("event", kind="key", code=29, pressed=True)
        await asyncio.sleep(3)
        first.write("release")
        videos[0].watch(144)
        await wait_for(
            lambda: videos[0].size == 144 and all(v.size == 240 for v in videos[1:])
        )
        await asyncio.sleep(4)
        after = await sample()
        assert after[0]["peak"] == 2 and after[0]["keys"] == after[0]["contacts"] == 0
        for n, (old, new) in enumerate(zip(before, after)):
            assert old.get("taps", 0) + (n == 0) == new.get("taps", 0), "input drift"
            assert old["launch"] == new["launch"] and new["frames"] > old["frames"], (
                "run changed or stalled"
            )
        first.write("pause")
        await asyncio.sleep(5)
        paused = await sample()
        assert all(
            a["launch"] == b["launch"] and b["frames"] > a["frames"]
            for a, b in zip(after, paused)
        )
        videos[0].watch(240)
        await wait_for(lambda: videos[0].size == 240)
        started = time.monotonic()
        counts = [v.frames for v in videos]
        checkpoints = [n for n in (30, 60, 120) if n <= minutes] or [0]
        stops = set()
        for minute in checkpoints:
            until = started + (minute * 60 or 15)
            while time.monotonic() < until:
                await asyncio.sleep(min(5, until - time.monotonic()))
                for n, v in enumerate(videos):
                    if (
                        v.disconnected
                        or not v.instance.visible
                        or v.instance.status != "running"
                    ):
                        stops.add(n)
            elapsed = time.monotonic() - started
            final = await sample()
            report = []
            for n, (v, current) in enumerate(zip(videos, final)):
                if (
                    current["launch"] != paused[n]["launch"]
                    or current["frames"] <= paused[n]["frames"]
                ):
                    stops.add(n)
                report.append(
                    dict(
                        model=v.instance.slot.model,
                        display=v.instance.display,
                        user=v.instance.slot.user,
                        **v.instance.metrics,
                        stallsOver5s=v.gaps,
                        receivedFps=round((v.frames - counts[n]) / elapsed, 2),
                        adbReadMedianMs=statistics.median(v.latency),
                        networkLatency="Not Tested",
                    )
                )
            print(
                json.dumps(
                    dict(
                        count=len(videos),
                        seconds=round(elapsed, 2),
                        stopped=len(stops),
                        screens=report,
                    )
                ),
                flush=True,
            )
        assert not stops
        await first.stop()
        await first.start()
        await wait_for(lambda: first.visible)
        await asyncio.sleep(5)
        reopened = await sample()
        assert [r["marker"] for r in final] == [r["marker"] for r in reopened]
        assert final[0]["launch"] != reopened[0]["launch"]
        assert all(a["launch"] == b["launch"] for a, b in zip(final[1:], reopened[1:]))
        print("Independent restart and persistent app markers verified")
    finally:
        for w in workers:
            w.cancel()
        await asyncio.gather(*workers, return_exceptions=True)
        await asyncio.gather(*(i.detach() for i in instances))


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--minutes", type=int, choices=(0, 30, 60, 120), default=0)
    parser.add_argument("targets", nargs="+", metavar="ADB_SERIAL:USER")
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Checks require assertions")
    for name in ("bridge.jar", "fixture.apk"):
        print(name, hashlib.sha256((ROOT / "build" / name).read_bytes()).hexdigest())
    instances = await asyncio.gather(*(setup(target) for target in args.targets))
    if len({i.slot.pin for i in instances}) != len(instances):
        raise ValueError("Duplicate target")
    await qualify(instances, args.minutes)


if __name__ == "__main__":
    asyncio.run(main())
