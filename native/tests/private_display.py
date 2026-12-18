"""Counter-only secure window and screen-off test on a disposable lab AVD."""

import asyncio
import os
import re
import sys
from pathlib import Path

import av

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from qualify import Capture, read, ready, setup, verify_apk, wait_for
from runtime import execute


class Privacy(Capture):
    def __init__(self, instance):
        super().__init__(instance)
        self.leaked = False
        self.received = 0
        self.black = 0

    def frame(self, meta, data):
        self.received += 1
        frame = self.decoder.decode(av.Packet(data))[0].reformat(format="rgb24")
        # The disposable secure dialog is solid magenta. No raw images or
        # sampled pixels are logged. Require a positive redaction witness too.
        plane = frame.planes[0]
        pixels = memoryview(plane)
        offset = frame.height // 2 * plane.line_size + 3 * (frame.width // 2)
        red, green, blue = pixels[offset : offset + 3]
        if red > 160 and green < 80 and blue > 160:
            self.leaked = True
        if max(red, green, blue) < 25:
            self.black += 1
        if not self.size and self.black == 0:
            self.size = frame.height


async def verify(serial, name):
    # Never send power keys to a phone or to an existing owner AVD.
    if not re.fullmatch(r"emulator-[0-9]+", serial) or not re.fullmatch(
        r"Counter_[a-zA-Z0-9]{8}_0", name
    ):
        raise ValueError("Expected disposable emulator")
    lab = Path(os.environ["ANDROID_AVD_HOME"]).resolve()
    if lab.name != "pair." + name.split("_")[1] or not (lab / (name + ".avd")).is_dir():
        raise ValueError("Expected the current lab directory")
    adb = ("adb", "-s", serial)

    async def power(key):
        actual = await execute(*adb, "emu", "avd", "name")
        if actual.splitlines()[0].decode() != name:
            raise ValueError("Lab AVD changed")
        await execute(*adb, "shell", "input", "keyevent", key)

    await verify_apk(serial, 0, "dev.wut.cover", "cover.apk")
    instance = await setup(serial + ":0")

    async def ping():
        while True:
            instance.tick()
            await asyncio.sleep(1)

    task = asyncio.create_task(ping())
    try:
        await instance.start()
        await wait_for(lambda: instance.visible)
        preview = Capture(instance)
        preview.watch(240)
        await wait_for(lambda: preview.size == 240)
        before = await ready(instance)
        video = Privacy(instance)
        video.watch(240)
        await wait_for(lambda: video.size == 240)
        for pressed in (True, False):
            instance.write("event", kind="key", code=142, pressed=pressed)
        async with asyncio.timeout(20):
            while (await read(instance)).get("secureDraws", 0) < 1:
                await asyncio.sleep(0.2)
        await wait_for(lambda: video.black > 0, 15)
        async with asyncio.timeout(20):
            while (await read(instance)).get("secureDraws", 0) < 2:
                await asyncio.sleep(0.2)
        assert not video.leaked, "Secure overlay visible in non-secure stream"
        print("Secure Counter overlay rendered and redacted", flush=True)
        try:
            await power("KEYCODE_SLEEP")
            await wait_for(lambda: not instance.visible and video.blanks, 15)
            frames = video.received
            instance.write("event", kind="down", pointer=0, x=0.5, y=0.5)
            await asyncio.sleep(2)
            assert video.received == frames
        finally:
            await power("KEYCODE_WAKEUP")
        # This fresh emulator has no PIN. Do not attempt credential entry.
        await execute(*adb, "shell", "wm", "dismiss-keyguard")
        await wait_for(lambda: instance.visible, 20)
        preview.size = 0
        preview.watch(240)
        await wait_for(lambda: preview.size == 240)
        after = await read(instance)
        assert before["marker"] == after["marker"] and before.get(
            "taps", 0
        ) == after.get("taps", 0)
        print("Screen-off blocked input and video. Counter resumed.", flush=True)

        # Put a real second application's ordinary task on this private
        # display, without granting overlay permissions or using FLAG_SECURE.
        cover = Privacy(instance)
        cover.watch(240)
        await wait_for(lambda: cover.size == 240, 15)
        await execute(*adb, "shell", "am", "start", "--display", str(instance.display),
                      "-n", "dev.wut.cover/.Cover")
        await wait_for(lambda: not instance.visible and cover.blanks, 5)
        expected = f"drawn-{instance.display}".encode()

        async def witness():
            return await execute(*adb, "shell", "run-as", "dev.wut.cover", "cat", "files/result")

        async with asyncio.timeout(4):
            while True:
                try:
                    if (await witness()).strip() == expected:
                        break
                except RuntimeError:
                    pass  # first draw has not written the witness yet
                await asyncio.sleep(0.1)
        received = cover.received
        for kind in ("down", "up"):
            instance.write("event", kind=kind, pointer=0, x=0.5, y=0.5)
        await asyncio.sleep(1)
        assert not instance.visible and cover.received == received
        assert (await witness()).strip() == expected, "Foreign task received input"
        await wait_for(lambda: instance.visible, 15)
        assert not cover.leaked, "Foreign task was visible in the stream"
        preview.size = 0
        preview.expected = 0x10000 | int(before["marker"][:4], 16)
        preview.watch(240)
        await wait_for(lambda: preview.size == 240, 15)
        restored = await read(instance)
        assert not preview.bad, f"{preview.bad} unverified picture(s) on return from foreign task"
        assert before["marker"] == restored["marker"]
        assert after.get("taps", 0) == restored.get("taps", 0)
        print("Separate UID task blocked video and input, Counter marker restored", flush=True)
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await instance.detach()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Checks require assertions")
    asyncio.run(verify(*sys.argv[1:]))
