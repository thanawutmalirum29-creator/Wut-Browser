"""Local browser integration ONLY. Exercise broker, not Android, using a generated picture."""

import asyncio
import secrets
import sys
import uuid
from fractions import Fraction
from pathlib import Path

import av
from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from host import Manager, application
from runtime import ROOT, Catalog, Slot, digest


def jpeg(h):
    w = h // 2
    frame = av.VideoFrame(w, h, "yuvj420p")
    for plane, color in zip(frame.planes, [150, 105, 75]):
        plane.update(bytes([color]) * plane.buffer_size)
    encoder = av.CodecContext.create("mjpeg", "w")
    encoder.width, encoder.height, encoder.pix_fmt, encoder.time_base = (
        w,
        h,
        "yuvj420p",
        Fraction(1, 15),
    )
    return bytes(encoder.encode(frame)[0])


class Fixture(Manager):
    async def run(self):
        pictures = {h: jpeg(h) for h in (144, 240, 360, 480, 720, 1080)}
        while True:
            for inst in self.live.values():
                s = inst.viewer
                if s and s.settings:
                    s.frame(dict(format="jpeg"), pictures[s.settings[0]])
            await asyncio.sleep(0.25)


async def main():
    import logging
    import os

    if os.getenv("TRACE_WUT"):
        logging.basicConfig(level=logging.DEBUG)
    catalog = Catalog(":memory:")
    manager = Fixture(catalog, None)
    joint = sys.argv[1:] in (["--grid-a"], ["--grid-b"])
    port = (18436 if sys.argv[1] == "--grid-a" else 18437) if joint else 18431
    for n in range(1 if joint else 18):
        host = "host-" + str(n // 2)
        slot = Slot(
            str(uuid.uuid4()),
            host,
            host,
            n % 2,
            "",
            "dev.wut.fixture",
            digest(str(n)),
            n,
            "Fixture",
            "Counter",
            360,
            720,
            160,
        )
        catalog.add(slot)
        key = catalog.create(slot.id, f"Account {n + 1}", "")
        if joint:
            # A deliberately duplicated fixture UUID exercises namespacing.
            key = "00000000-0000-4000-8000-000000000001"
            catalog.db.execute("UPDATE instances SET id=?", (key,))
        inst = manager.get(catalog.instances()[key])
        inst.visible = inst.can_input = True
        inst.run = str(uuid.uuid4())
        inst.status = "running"
        inst.display = 1 + n % 2
    secret = secrets.token_urlsafe(32)
    catalog.invite("test", secret, "control", list(catalog.slots()))
    server = application(manager, "http://127.0.0.1:18431", ROOT.parent / "web/dist")
    if joint:
        from peer_sites import site
        server = site(manager, port == 18436)
    runner = web.AppRunner(server)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", port).start()
    print(secret, flush=True)
    await asyncio.Event().wait()


if __name__ == "__main__":
    asyncio.run(main())
