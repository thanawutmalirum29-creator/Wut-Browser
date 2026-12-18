import asyncio
import json
import time
import unittest
import uuid
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from test_runtime import Socket, target

from host import Manager, Peer
from runtime import Catalog, Instance
from stream import Stream


def process():
    stdin = Mock()
    stdin.is_closing.return_value = False
    stdin.transport.get_write_buffer_size.return_value = 0
    return SimpleNamespace(stdin=stdin, stdout=asyncio.StreamReader(), wait=AsyncMock())


def packet(proc, msg, data=b""):
    for buf in (json.dumps(msg).encode(), data):
        proc.stdout.feed_data(len(buf).to_bytes(4, "big") + buf)


class Boundaries(unittest.IsolatedAsyncioTestCase):
    async def test_older_bridge_cannot_grant_untargeted_app_control(self):
        for targeted in (False, True):
            proc = process()
            packet(proc, dict(display=2, hardwareLimit=0, canInput=True, targetedInput=targeted))
            slot = replace(target(0), package="dev.wut.example")
            inst = Instance(slot, SimpleNamespace(open=AsyncMock(return_value=proc)))
            await inst.start()
            self.assertEqual(inst.can_input, targeted)
            await inst.detach()
            self.assertFalse(inst.can_input)

    async def test_non_private_id_fails_before_reading_frames(self):
        proc = process()
        packet(proc, {"display": 0, "hardwareLimit": 1})
        inst = Instance(target(0), SimpleNamespace(open=AsyncMock(return_value=proc)))
        with self.assertRaises(ValueError):
            await inst.start()
        proc.stdin.close.assert_called_once()
        self.assertEqual(inst.status, "unavailable")
        self.assertFalse(inst.visible)

    async def test_previous_generation_cannot_reach_new_viewer(self):
        inst = Instance(target(0), None)
        inst.proc = proc = process()
        inst.visible = True
        inst.write("video")
        previous = inst.generation
        inst.write("pause")
        inst.write("video")
        inst.viewer = Mock(close=AsyncMock())
        for gen in (previous, inst.generation):
            packet(proc, {"generation": gen, "format": "jpeg"}, str(gen).encode())
        proc.stdout.feed_eof()
        await inst.read()
        inst.viewer.frame.assert_called_once_with(
            {"generation": 3, "format": "jpeg"}, b"3"
        )

    async def test_timeout_blanks_only_affected_stream(self):
        a, b = Instance(target(0), None), Instance(target(2), None)
        for inst in (a, b):
            inst.visible = True
            inst.reader = Mock()
            inst.reader.done.return_value = False
            inst.viewer = Mock()
            inst.write = Mock()
            inst.last_seen = time.monotonic()
        a.last_seen -= 20
        a.tick()
        b.tick()
        self.assertFalse(a.visible)
        a.viewer.blank.assert_called_once()
        a.write.assert_any_call("pause")
        self.assertTrue(b.visible)
        b.viewer.blank.assert_not_called()

    async def test_codec_reservations_are_per_device(self):
        manager = Manager(None, None)
        for n in range(3):
            inst = manager.live[n] = Instance(target(n), None)
            inst.visible, inst.limit = True, 1
            peer = SimpleNamespace(manager=manager, focus=None, allowed=lambda _: True)
            viewer = inst.viewer = Stream(peer, n, inst, str(uuid.uuid4()))
            viewer.pc, viewer.sender = Mock(), True
            viewer.quality({"height": 720, "fps": 30})
        a, b, c = (i.viewer for i in manager.live.values())
        self.assertEqual(a.settings, (720, 30, True))
        self.assertEqual(b.settings, (720, 15, False))
        self.assertEqual(c.settings, (720, 30, True))
        a.frame({"format": "jpeg"}, b"fallback")
        b.adjust()
        self.assertEqual(a.settings, (720, 15, False))
        self.assertEqual(b.settings, (720, 30, True))
        b.instance.metrics["pressure"] = True
        b.adjust()
        self.assertEqual(b.settings, (360, 5, False))

    async def test_view_only_display_even_with_control_grant(self):
        catalog = Catalog(":memory:")
        self.addCleanup(catalog.db.close)
        slot = target(0)
        catalog.add(slot)
        key = catalog.create(slot.id, "A", "")
        catalog.invite("owner", "secret", "control", [slot.id])
        manager = Manager(catalog, None)
        peer = Peer(manager, Socket(), "secret")
        inst = manager.get(catalog.instances()[key])
        inst.visible = True
        inst.status = "running"
        req = {"id": key, "token": str(uuid.uuid4())}
        await peer.handle(dict(op="watch", run="", height=240, fps=5, **req))
        inst.viewer.last = time.monotonic()
        self.addAsyncCleanup(inst.viewer.close)
        with self.assertRaises(PermissionError):
            await peer.handle(dict(op="focus", **req))
        self.assertIsNone(peer.focus)
