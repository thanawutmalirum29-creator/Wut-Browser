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
    many = os.environ.get("MANAGER_MANY") == "true"
    mode = "disposable-batch" if many else "disposable-avd"
    probe = await asyncio.create_subprocess_exec(*run, "dev.wut.browser.games.CloneProbe", mode,
        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE)
    response, _ = await asyncio.wait_for(probe.communicate(), 180)
    if probe.returncode:
        raise RuntimeError(f"Test profile allocation failed on disposable guest (exit {probe.returncode})")
    matches = re.fullmatch(rb"WUT_PROFILE=(\d+(?:,\d+)?)", response.strip())
    if not matches:
        raise RuntimeError("Missing isolated installation")
    users = [int(value) for value in matches[1].split(b",")]
    if len(set(users)) != len(users) or len(users) != (2 if many else 1) or any(not 0 < u < 21474 for u in users):
        raise RuntimeError("Unexpected profile allocation")
    print("New managed profile" if not many else "New CLONE + WORK profiles", users, flush=True)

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
        owners[proc] = uid
        info, _ = await read_packet(proc.stdout)
        if info["display"] <= 0:
            raise RuntimeError("No private display")
        print(f"Counter user {uid} on private display {info['display']}", flush=True)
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
                        print(f"Counter JPEG user {owners[proc]}, check {gen}", flush=True)
                        return

    async def close(proc):
        proc.stdin.close()
        await asyncio.wait_for(proc.wait(), 15)
        processes.remove(proc)

    processes = []
    owners = {}
    try:
        identities = [0, *users]

        async def verify_displays(generation):
            if len({display for _, display in screens}) != len(identities):
                raise RuntimeError("Duplicate display")
            await asyncio.gather(*(video(proc, generation) for proc, _ in screens))
            tokens = await asyncio.gather(*(marker(uid) for uid in identities))
            if not all(tokens) or len(set(tokens)) != len(identities):
                raise RuntimeError("Duplicate data owner")
            return tokens

        screens = [await stream(uid) for uid in identities]
        original = await verify_displays(1)
        await close(screens[-1][0])
        await asyncio.gather(*(video(proc, 2) for proc, _ in screens[:-1]))
        screens[-1] = await stream(identities[-1])
        if original != await verify_displays(3):
            raise RuntimeError("Changed storage after relaunch")
        print(f"Counter only: {len(screens)} distinct UIDs, storage and JPEG displays. Others survived copy restart.")
    finally:
        await asyncio.gather(*(close(p) for p in processes[:]), return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(main())
