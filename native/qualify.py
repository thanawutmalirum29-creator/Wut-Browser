"""Opt-in instrumented Android check. Can target only the disposable Wut Counter."""

import argparse
import asyncio
import hashlib
import json
import re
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
    # SharedPreferences replaces probe.xml on a background thread. An ADB
    # reader can observe the create/truncate window. Retry only incomplete
    # reads, never retry the input or a mismatching test assertion.
    for attempt in range(4):
        try:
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
                timeout=15,
            )
            return {
                e.attrib["name"]: e.text
                if e.tag == "string"
                else int(e.attrib["value"])
                for e in xml.fromstring(raw)
            }
        except (xml.ParseError, RuntimeError):
            if attempt == 3:
                raise
            await asyncio.sleep(0.1 * (attempt + 1))


async def ready(instance):
    # Android can render a starting window and then recreate the activity
    # behind an InputSink. Establish a moving baseline before the first input.
    # A private display need not have keyboard focus until its first touch.
    # Never retry an input or discard a restart after that baseline.
    async with asyncio.timeout(60):
        previous = await read(instance)
        while True:
            await asyncio.sleep(1)
            current = await read(instance)
            if (
                instance.visible
                and current.get("launch") == previous.get("launch")
                and current["frames"] >= 21
                and current["frames"] > previous["frames"]
                and (not instance.targeted_input or current.get("resumed") == 1)
            ):
                return current
            previous = current


def stripe(frame):
    # Counter renders 16 marker bits and two calibration cells, LSB first.
    gray = frame.reformat(format="gray")
    plane = gray.planes[0]
    pixels = memoryview(plane)
    row = gray.height // 6 * plane.line_size
    return sum(
        1 << bit
        for bit in range(18)
        if pixels[row + (2 * bit + 1) * gray.width // 36] > 127
    )


def check_sample(previous, current, target=None, held=False):
    for n, (old, new) in enumerate(zip(previous, current, strict=True)):
        assert old["marker"] == new["marker"], f"storage changed on {n}"
        assert old["launch"] == new["launch"], f"relaunch on {n}"
        assert old.get("taps", 0) + (target == n) == new.get("taps", 0), (
            f"touch drift on {n}"
        )
        active = held and target == n
        assert new["contacts"] == 2 * active and new["keys"] == int(active), (
            f"input state on {n}"
        )


class Capture:
    def __init__(self, instance):
        self.instance = instance
        self.frames = 0
        self.size = 0
        self.gaps = 0
        self.last = None
        self.latency = []
        self.disconnected = False
        self.decoder = av.CodecContext.create("mjpeg", "r")
        self.expected = None
        self.picture = None
        self.changed = None
        self.bad = 0
        self.blanks = 0

    def blank(self):
        self.blanks += 1
        self.size = 0

    async def close(self):
        self.disconnected = True
        self.instance.viewer = None

    def frame(self, meta, data):
        now = time.monotonic()
        frame = self.decoder.decode(av.Packet(data))[0]
        mark = stripe(frame)
        if mark >> 16 != 1 or (self.expected is not None and mark != self.expected):
            if self.expected is not None:
                self.bad += 1
            return
        if self.last and now - self.last > 5:
            self.gaps += 1
        if self.picture != data:
            self.picture = data
            self.changed = now
        self.last = now
        self.frames += 1
        self.size = frame.height

    def live(self, now):
        return (
            not self.disconnected
            and self.instance.visible
            and self.instance.status == "running"
            and not self.instance.observed_error
            and self.bad == 0
            and self.changed is not None
            and now - self.changed <= 5
        )

    def watch(self, height):
        self.instance.viewer = self
        self.instance.write("video", height=height, fps=5, hardware=False)

    async def sample(self):
        before = time.monotonic()
        result = await read(self.instance)
        self.latency.append(round(1000 * (time.monotonic() - before)))
        return result


async def verify_apk(serial, user, package, filename):
    # A package name alone cannot establish that this is our test program.
    adb = ("adb", "-s", serial)
    raw = await execute(*adb, "shell", "pm", "path", "--user", str(user), package)
    path = raw.decode().strip().removeprefix("package:")
    if not re.fullmatch(r"/data/app/[a-zA-Z0-9_=/~.+-]+/base[.]apk", path):
        raise ValueError("Expected a single installed test APK")
    installed = await execute(*adb, "exec-out", "cat", path)
    if installed != (ROOT / "build" / filename).read_bytes():
        raise ValueError("Test APK does not match this build")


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
    await verify_apk(serial, args.user, FIXTURE, "fixture.apk")
    return Instance(await provision(args), AndroidRuntime())


async def qualify(instances, minutes, require_targeted=False):
    async def ping():
        while True:
            for inst in instances:
                inst.tick()
            await asyncio.sleep(1)

    workers = [asyncio.create_task(ping())]
    live = dict(enumerate(instances))
    for serial in {i.slot.serial for i in instances}:
        workers.append(asyncio.create_task(monitor(serial, live)))
    try:
        print("Starting private displays", len(instances), flush=True)
        await asyncio.gather(*(i.start() for i in instances))
        await wait_for(lambda: all(i.visible for i in instances))
        assert all(i.display > 0 for i in instances)
        assert all(i.can_input for i in instances), "Counter input unavailable"
        print("UID-targeted input", sum(i.targeted_input for i in instances), "of", len(instances))
        if require_targeted:
            assert all(i.targeted_input for i in instances), "UID targeting required"
        assert len({(i.slot.serial, i.display) for i in instances}) == len(instances)
        print("Private tasks visible", flush=True)
        videos = [Capture(i) for i in instances]
        for v in videos:
            v.watch(240)
        await wait_for(lambda: all(v.size == 240 for v in videos))

        async def sample():
            return await asyncio.gather(*(v.sample() for v in videos))

        before = await asyncio.gather(*(ready(i) for i in instances))
        assert len({r["marker"] for r in before}) == len(instances), (
            "duplicate app storage"
        )
        assert len({r["marker"][:4] for r in before}) == len(instances), (
            "ambiguous visual Counter markers"
        )
        for v, record in zip(videos, before):
            v.expected = 0x10000 | int(record["marker"][:4], 16)
            v.size = 0
        await wait_for(lambda: all(v.size == 240 for v in videos))
        print("Decoded Counter pictures match isolated storage", flush=True)
        print("Initially focused windows", sum(r.get("focused", 0) for r in before))

        # Exercise every destination and check all peers on each transition.
        previous = before
        for n, current in enumerate(instances):
            for index in (0, 1):
                current.write(
                    "event", kind="down", pointer=index, x=0.3 + index * 0.3, y=0.5
                )
            current.write("event", kind="key", code=29, pressed=True)
            try:
                await asyncio.sleep(2)
                held = await sample()
                print(
                    "Held on",
                    n,
                    "contacts/keys",
                    [(r["contacts"], r["keys"]) for r in held],
                )
                check_sample(previous, held, n, held=True)
            finally:
                current.write("release")
            videos[n].watch(144)
            await wait_for(
                lambda n=n: all(
                    v.size == (144 if j == n else 240) for j, v in enumerate(videos)
                )
            )
            await asyncio.sleep(2)
            released = await sample()
            check_sample(held, released)
            assert released[n]["peak"] == 2
            assert all(b["frames"] > a["frames"] for a, b in zip(previous, released))
            previous = released
            videos[n].watch(240)
            await wait_for(lambda n=n: videos[n].size == 240)
        first = instances[0]
        first.write("pause")
        await asyncio.sleep(1)
        snapshot = [v.frames for v in videos]
        await asyncio.sleep(4)
        paused = await sample()
        check_sample(previous, paused)
        assert videos[0].frames == snapshot[0], "paused stream still sending"
        assert all(v.frames > count for v, count in zip(videos[1:], snapshot[1:]))
        assert all(b["frames"] > a["frames"] for a, b in zip(previous, paused))
        videos[0].size = 0
        videos[0].watch(240)
        await wait_for(lambda: videos[0].size == 240)
        assert all(not v.bad and not v.blanks for v in videos)
        print(
            "Two contacts, key down, release, resize and independent pause verified",
            flush=True,
        )
        for v in videos:
            v.gaps = 0
        started = time.monotonic()
        counts = [v.frames for v in videos]
        checkpoints = [n for n in (30, 60, 120) if n <= minutes] or [0]
        stops = set()
        for minute in checkpoints:
            until = started + (minute * 60 or 15)
            while time.monotonic() < until:
                await asyncio.sleep(min(5, until - time.monotonic()))
                for n, v in enumerate(videos):
                    now = time.monotonic()
                    if not v.live(now) or v.gaps or v.blanks:
                        print("Interrupted", n, v.instance.status, dict(
                            visible=v.instance.visible, disconnected=v.disconnected,
                            error=v.instance.observed_error, gaps=v.gaps, bad=v.bad,
                            blanks=v.blanks, secondsSinceChange=round(now-(v.changed or started), 2),
                            **v.instance.metrics,
                        ))
                        stops.add(n)
                if stops:
                    raise RuntimeError(
                        f"Counter or video interrupted on {sorted(stops)}"
                    )
            elapsed = time.monotonic() - started
            # Freeze numerators before slow ADB queries, at the same time as
            # the elapsed-time denominator, even on unaccelerated VMs.
            totals = [v.frames for v in videos]
            final = await sample()
            check_sample(paused, final)
            report = []
            for n, (v, current) in enumerate(zip(videos, final)):
                if (
                    not v.live(time.monotonic())
                    or v.gaps
                    or v.blanks
                    or current["launch"] != paused[n]["launch"]
                    or current["frames"] <= paused[n]["frames"]
                ):
                    stops.add(n)
                report.append(
                    dict(
                        model=v.instance.slot.model,
                        display=v.instance.display,
                        user=v.instance.slot.user,
                        targetedInput=v.instance.targeted_input,
                        **v.instance.metrics,
                        stallsOver5s=v.gaps,
                        receivedFps=round((totals[n] - counts[n]) / elapsed, 2),
                        adbReadMedianMs=statistics.median(v.latency),
                        networkLatency="Not Tested",
                    )
                )
            print(
                json.dumps(
                    {
                        "workload": "dev.wut.fixture",
                        "checkpointMinutes": minute,
                        "count": len(videos),
                        "seconds": round(elapsed, 2),
                        "stopped": len(stops),
                        "screens": report,
                    }
                ),
                flush=True,
            )
            paused = final
        assert not stops
        await first.stop()
        await first.start()
        await wait_for(lambda: first.visible)
        restarted = Capture(first)
        restarted.expected = videos[0].expected
        restarted.watch(240)
        await wait_for(lambda: restarted.size == 240)
        await asyncio.sleep(2)
        reopened = await sample()
        assert [r["marker"] for r in final] == [r["marker"] for r in reopened]
        assert [r["taps"] for r in final] == [r["taps"] for r in reopened]
        assert all(a["frames"] < b["frames"] for a, b in zip(final[1:], reopened[1:]))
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
    parser.add_argument("--require-targeted", action="store_true")
    parser.add_argument("targets", nargs="+", metavar="ADB_SERIAL:USER")
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Checks require assertions")
    for name in ("bridge.jar", "fixture.apk"):
        print(name, hashlib.sha256((ROOT / "build" / name).read_bytes()).hexdigest())
    instances = await asyncio.gather(*(setup(target) for target in args.targets))
    if len({i.slot.pin for i in instances}) != len(instances):
        raise ValueError("Duplicate target")
    await qualify(instances, args.minutes, args.require_targeted)


if __name__ == "__main__":
    asyncio.run(main())
