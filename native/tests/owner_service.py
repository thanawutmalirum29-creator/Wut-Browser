"""Short check of an authorized root monitor on an empty userdebug emulator."""

import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from budget import Budget
from performance import root_path, root_sample
from runtime import ROOT, execute


async def verify(serial):
    adb = ("adb", "-s", serial, "shell")
    if (await execute(*adb, "id", "-u")).strip() != b"2000":
        raise PermissionError("Expected a non-root ADB bridge")
    enforcing = (await execute(*adb, "getenforce")).strip()
    if enforcing != b"Enforcing":
        raise PermissionError("Expected enforcing lab AVD")
    path = root_path(serial)
    if path.exists():
        raise RuntimeError("Existing root monitor")
    proc = await asyncio.create_subprocess_exec(
        sys.executable, "-u", str(ROOT / "root_monitor.py"), serial, "--aosp"
    )
    try:
        async with asyncio.timeout(25):
            while not path.exists():
                if proc.returncode is not None:
                    raise RuntimeError("Monitor terminated before sampling")
                await asyncio.sleep(0.25)
        metrics = root_sample(json.loads(path.read_text()))
        if "zramBytes" not in metrics:
            raise RuntimeError("No zRAM sample")
        quality = Budget(fps=5, height=240).quality(720, 15, metrics)
        if quality != (240, 5):
            raise RuntimeError("Host limits were ignored")
        print("Root zRAM bytes", metrics["zramBytes"], "GPU available", "gpu" in metrics)
    finally:
        if proc.returncode is None:
            proc.send_signal(2)  # SIGINT allows root_monitor to close ADB and the sample file.
        await asyncio.wait_for(proc.wait(), 10)
    if path.exists() or (await execute(*adb, "id", "-u")).strip() != b"2000":
        raise RuntimeError("Monitor shutdown or ADB isolation failed")
    if (await execute(*adb, "getenforce")).strip() != enforcing:
        raise RuntimeError("Changed security policy")
    print("Monitor stopped, ADB UID 2000, SELinux Enforcing")


if __name__ == "__main__":
    asyncio.run(verify(sys.argv[1]))
