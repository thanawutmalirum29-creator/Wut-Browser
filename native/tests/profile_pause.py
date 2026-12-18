"""Stop and resume only the managed user just created for this empty test AVD."""

import asyncio
import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from qualify import Capture, read, ready, setup, wait_for
from runtime import ROOT, execute


async def verify(serial, name, profile):
    lab = Path(os.environ["ANDROID_AVD_HOME"]).resolve()
    if (not __debug__ or serial != "emulator-5554"
            or not re.fullmatch("Counter_[a-zA-Z0-9]{8}_0", name)
            or lab.parent != ROOT / "private" or lab.name != "pair." + name.split("_")[1]
            or not (lab / (name + ".avd")).is_dir()
            or not re.fullmatch("[1-9][0-9]*", profile)):
        raise ValueError("Expected the disposable managed profile on the first test AVD")
    adb = ("adb", "-s", serial)

    async def check():
        actual = await execute(*adb, "emu", "avd", "name")
        users = await execute(*adb, "shell", "pm", "list", "users")
        if (actual.splitlines()[0].decode() != name or
                f"UserInfo{{{profile}:WutProfile:" not in users.decode()):
            raise ValueError("Lab profile changed")

    await check()
    owner, managed = await asyncio.gather(setup(serial + ":0"), setup(serial + ":" + profile))

    async def ping():
        while True:
            owner.tick()
            managed.tick()
            await asyncio.sleep(1)

    task = asyncio.create_task(ping())

    async def start(inst):
        await inst.start()
        await wait_for(lambda: inst.visible, 45)
        viewer = Capture(inst)
        viewer.watch(240)
        await wait_for(lambda: viewer.size == 240, 30)
        record = await ready(inst)
        viewer.expected = 0x10000 | int(record["marker"][:4], 16)
        viewer.size = 0
        await wait_for(lambda: viewer.size == 240, 15)
        return viewer, record

    try:
        (live, original), (paused, prior) = await asyncio.gather(start(owner), start(managed))
        assert original["marker"] != prior["marker"]
        await check()
        try:
            # This managed user belongs to the current user's group. Android
            # requires -f to stop only that related, disposable profile.
            await execute(*adb, "shell", "am", "stop-user", "-w", "-f", profile)
            if (await execute(*adb, "shell", "am", "get-current-user")).strip() != b"0":
                raise RuntimeError("Owner user changed during managed-profile stop")
            await wait_for(lambda: not managed.visible and (paused.disconnected or paused.blanks), 20)
            frames = paused.frames
            managed.write("event", kind="down", pointer=0, x=0.5, y=0.5)
            await asyncio.sleep(2)
            assert not managed.visible and paused.frames == frames
            assert live.live(time.monotonic()) and not live.blanks
            await managed.detach()
        finally:
            await check()
            await execute(*adb, "shell", "am", "start-user", "-w", profile)
        _, resumed = await start(managed)
        survivor = await read(owner)
        assert prior["marker"] == resumed["marker"]
        assert prior.get("taps", 0) == resumed.get("taps", 0)
        assert original["launch"] == survivor["launch"] and survivor["frames"] > original["frames"]
        assert original["marker"] == survivor["marker"] and original.get("taps", 0) == survivor.get("taps", 0)
        assert not live.bad and not live.blanks
        print("Managed profile stopped without input or video, reopened with same marker, owner continued")
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await asyncio.gather(owner.detach(), managed.detach())


if __name__ == "__main__":
    asyncio.run(verify(*sys.argv[1:]))
