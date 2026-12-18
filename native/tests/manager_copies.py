"""Two copies of a disposable, local-only test app on the newly created CI guest."""
import asyncio
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from runtime import execute, read_packet

ADB = ("adb", "-s", "emulator-5554", "shell", "-T")
FIXTURE = "dev.wut.fixture"


async def main():
    if (os.environ.get("GITHUB_JOB") != "manager-device"
            or os.environ.get("GITHUB_REF") != "refs/heads/work/game-diagnostics"
            or ((await execute(*ADB, "getprop", "ro.kernel.qemu")).strip() != b"1"
                and (await execute(*ADB, "getprop", "ro.boot.qemu")).strip() != b"1")
            or (await execute(*ADB, "id", "-u")).strip() != b"2000"):
        raise PermissionError("Requires disposable CI emulator and non-root shell")
    apk = (await execute(*ADB, "pm", "path", "dev.wut.browser")).decode().strip()
    if not re.fullmatch(r"package:/data/app/[\w=+~/.-]+/base.apk", apk):
        raise RuntimeError("Unexpected debug installation")
    run = (*ADB, "CLASSPATH=" + apk[8:], "app_process", "/")
    # Show only the disposable probe's stack trace. The shared ADB helper
    # deliberately suppresses stderr for commands on personal devices.
    probe = await asyncio.create_subprocess_exec(*run, "dev.wut.browser.games.CloneProbe", "disposable-avd",
        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE)
    response, _ = await asyncio.wait_for(probe.communicate(), 180)
    if probe.returncode:
        raise RuntimeError(f"Test profile allocation failed on disposable guest (exit {probe.returncode})")
    user = int(re.fullmatch(rb"WUT_PROFILE=(\d+)", response.strip())[1])
    if not 0 < user < 21474:
        raise RuntimeError("Missing isolated installation")
    print("New managed profile", user, flush=True)

    async def marker(uid):
        for _ in range(5):
            try:
                content = await execute(*ADB, "run-as", FIXTURE, "--user", str(uid),
                                        "cat", "shared_prefs/probe.xml")
                return ET.fromstring(content).find("./string[@name='marker']").text
            except (RuntimeError, ET.ParseError, AttributeError):
                await asyncio.sleep(.3)
        raise RuntimeError("Storage marker unavailable")

    async def stream(uid):
        cmd = (*run, "dev.wut.nativehost.Bridge", str(uid), FIXTURE)
        src = asyncio.StreamReader()
        src.feed_data(await execute(*cmd))
        src.feed_eof()
        approved, _ = await read_packet(src)
        if approved["uid"] // 100000 != uid or not re.fullmatch("[a-f0-9]{64}", approved["pin"]):
            raise RuntimeError("Wrong target")
        proc = await asyncio.create_subprocess_exec(*cmd, approved["pin"], "400", "720", "160", "-",
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)
        processes.append(proc)
        info, _ = await read_packet(proc.stdout)
        if info["display"] <= 0:
            raise RuntimeError("No private display")
        return proc, info["display"]

    async def video(proc, gen):
        async with asyncio.timeout(60):
            while True:
                proc.stdin.write(b'{"op":"ping"}\n')
                proc.stdin.write((json.dumps(dict(op="video", height=360, fps=5, hardware=False,
                                                   generation=gen)) + "\n").encode())
                await proc.stdin.drain()
                end = asyncio.get_running_loop().time() + 1
                while asyncio.get_running_loop().time() < end:
                    msg, data = await read_packet(proc.stdout)
                    if msg.get("generation") == gen and msg.get("format") == "jpeg" and data.startswith(b"\xff\xd8"):
                        return

    async def close(proc):
        proc.stdin.close()
        await asyncio.wait_for(proc.wait(), 15)
        processes.remove(proc)

    processes = []
    try:
        a, first = await stream(0)
        b, second = await stream(user)
        if first == second:
            raise RuntimeError("Duplicate display")
        await asyncio.gather(video(a, 1), video(b, 1))
        original, copy = await asyncio.gather(marker(0), marker(user))
        if not original or not copy or original == copy:
            raise RuntimeError("Duplicate data owner")
        await close(b)
        await video(a, 2)
        c, _ = await stream(user)
        await asyncio.gather(video(a, 3), video(c, 1))
        if original != await marker(0) or copy != await marker(user):
            raise RuntimeError("Changed storage after relaunch")
        print("Counter only: distinct UIDs, storage and JPEG displays. Original survived copy restart.")
    finally:
        await asyncio.gather(*(close(p) for p in processes[:]), return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(main())
