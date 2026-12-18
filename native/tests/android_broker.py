"""Loopback-only companion for web/tests/native-android.mjs. No mock media."""

import asyncio
import json
import os
import secrets
import sys
from pathlib import Path

from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from host import Manager, application
from qualify import read, ready, setup, wait_for
from runtime import ROOT, AndroidRuntime, Catalog, execute


async def main(targets):
    port = 18432
    joint = len(targets) == 2 and targets[0] in ("--grid-a", "--grid-b")
    if joint:
        port = 18436 if targets[0] == "--grid-a" else 18437
        targets = targets[1:]
    elif len(targets) == 2 and targets[0] in ("--host-a", "--host-b"):
        port = 18433 if targets[0] == "--host-a" else 18434
        targets = targets[1:]
    elif targets and targets[0] == "--grid" and len(targets) > 1:
        targets = targets[1:]
    elif len(targets) != 2:
        raise ValueError("Pass two distinct Counter SERIAL:USER targets")
    catalog = Catalog(":memory:")
    lab = Path(os.environ.get("ANDROID_AVD_HOME", ".")).resolve()
    recover = os.environ.get("WUT_TEST_RECONNECT") == "1"
    manager = Manager(catalog, AndroidRuntime(), recover_adb=recover)
    pair = await asyncio.gather(*(setup(t) for t in targets))
    for index, instance in enumerate(pair):
        catalog.add(instance.slot)
        key = catalog.create(instance.slot.id, f"Counter {index + 1}", "")
        manager.live[key] = instance
    secret = secrets.token_urlsafe(32)
    catalog.invite("loopback", secret, "control", list(catalog.slots()))
    server = application(manager, f"http://127.0.0.1:{port}", ROOT.parent / "web/dist")
    if joint:
        from peer_sites import site
        server = site(manager, port == 18436)
    runner = web.AppRunner(server, access_log=None)
    await runner.setup()
    try:
        await web.TCPSite(runner, "127.0.0.1", port).start()
        await asyncio.gather(*(i.start() for i in pair))
        await wait_for(lambda: all(i.visible for i in pair))
        await asyncio.gather(*(ready(i) for i in pair))
        # Pipe to one child, never pass an invitation in arguments, logs or URLs.
        print(secret, flush=True)
        while line := await asyncio.to_thread(sys.stdin.readline):
            if line.strip() == "detach":
                await pair[0].detach()
                pair[0].status = "disconnected"
                print("detached", flush=True)
            elif line.strip() == "reconnect" and recover:
                # Disrupt only the first freshly created test emulator, never
                # the entire ADB server, a phone or an owner's existing AVD.
                serial = pair[0].slot.serial
                name = "Counter_" + lab.name.removeprefix("pair.") + "_0"
                if (len(pair) != 2 or serial != "emulator-5554"
                        or lab.parent != ROOT / "private" or not lab.name.startswith("pair.")
                        or not (lab / (name + ".avd")).is_dir()):
                    raise ValueError("Expected a new lab emulator")
                adb = ("adb", "-s", serial)
                actual = await execute(*adb, "emu", "avd", "name")
                if actual.splitlines()[0].decode() != name:
                    raise ValueError("Lab AVD changed")
                old = pair[0].run
                await execute(*adb, "reconnect")
                await wait_for(lambda: pair[0].status == "disconnected", 15)
                print("lost", flush=True)
                await wait_for(lambda: pair[0].run != old and pair[0].visible, 60)
                await ready(pair[0])
                print("recovered", flush=True)
            elif line.strip() == "sample":
                samples = await asyncio.gather(*(read(i) for i in pair))
                print(json.dumps(samples), flush=True)
            else:
                break
    finally:
        await runner.cleanup()
        catalog.db.close()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
