import asyncio
import base64
import sqlite3
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import Mock

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

from host import Manager, Peer, verify_device
from performance import counters
from runtime import Catalog, Slot, bridge, digest, read_packet
from stream import event


class Socket:
    closed = False

    def __init__(self):
        self.messages = []

    async def send_json(self, data):
        self.messages.append(data)

    async def close(self, **kwargs):
        self.closed = True


def target(n):
    return Slot(
        str(uuid.uuid4()),
        f"h{n // 2}",
        f"serial{n // 2}",
        n % 2,
        "",
        "dev.wut.fixture",
        digest(str(n)),
        10000 + n,
        "model",
        "Counter",
        400,
        720,
        160,
    )


class Tests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "catalog"
        self.catalog = Catalog(self.path)
        self.addCleanup(self.catalog.db.close)
        self.a, self.b = target(0), target(1)
        self.catalog.add(self.a)
        self.catalog.add(self.b)
        self.catalog.invite("ipad", "a", "control", [self.a.id, self.b.id])
        self.catalog.invite("reader", "b", "view", [self.a.id])
        self.manager = Manager(self.catalog, None)
        self.peer = Peer(self.manager, Socket(), "a")
        self.reader = Peer(self.manager, Socket(), "b")

    def instance(self, slot):
        key = self.catalog.create(slot.id, "one", "")
        inst = self.manager.get(self.catalog.instances()[key])
        inst.write = Mock()
        inst.can_input = True
        inst.status, inst.visible, inst.run = "running", True, "epoch"
        return key, inst

    async def watch(self, key, peer):
        msg = dict(id=key, token=str(uuid.uuid4()))
        await peer.handle(dict(op="watch", run="epoch", fps=30, height=720, **msg))
        peer.streams[key].last = time.monotonic()
        return msg

    def test_receiver_binding_and_replay(self):
        def sign(key, nonce):
            point = key.public_key().public_bytes(
                serialization.Encoding.X962,
                serialization.PublicFormat.UncompressedPoint,
            )
            r, s = utils.decode_dss_signature(
                key.sign(("Wut Native v1 " + nonce).encode(), ec.ECDSA(hashes.SHA256()))
            )
            return dict(
                token="a",
                key=base64.b64encode(point),
                signature=base64.b64encode(
                    r.to_bytes(32, "big") + s.to_bytes(32, "big")
                ),
            )

        key = ec.generate_private_key(ec.SECP256R1())
        auth = sign(key, "first")
        verify_device(self.catalog, "first", auth)
        with self.assertRaises(InvalidSignature):
            verify_device(self.catalog, "next", auth)
        with self.assertRaises(PermissionError):
            verify_device(
                self.catalog,
                "next",
                sign(ec.generate_private_key(ec.SECP256R1()), "next"),
            )
        verify_device(self.catalog, "next", sign(key, "next"))
        self.catalog.revoke("ipad")
        with self.assertRaises(PermissionError):
            verify_device(self.catalog, "last", sign(key, "last"))

    def test_isolation_and_persistence(self):
        key = self.catalog.create(self.a.id, "one", "")
        with self.assertRaises(sqlite3.IntegrityError):
            self.catalog.create(self.a.id, "two", "")
        self.catalog.create(self.b.id, "two", "")
        self.catalog.edit(key, "renamed", "Group")
        reopened = Catalog(self.path)
        self.assertEqual(
            reopened.instances()[key],
            dict(id=key, slot=self.a.id, name="renamed", group="Group"),
        )
        reopened.remove(key)
        self.assertEqual(len(self.catalog.instances()), 1)
        self.assertIn(self.a.id, self.catalog.slots())
        reopened.db.close()

    async def test_focus_revocation_and_stale_input(self):
        first, a = self.instance(self.a)
        second, b = self.instance(self.b)
        one = await self.watch(first, self.peer)
        two = await self.watch(second, self.peer)
        down = dict(op="event", kind="down", x=0, y=0.5, pointer=0)
        await self.peer.handle(dict(op="focus", **one))
        await self.peer.handle(down | one)
        a.write.assert_any_call(
            "event", kind="down", x=0, y=0.5, pointer=0, mouse=False
        )
        await self.peer.handle(dict(op="focus", **two))
        a.write.assert_any_call("release")
        with self.assertRaises(PermissionError):
            await self.peer.handle(down | one)
        with self.assertRaises(PermissionError):
            await self.peer.handle(down | two | {"token": one["token"]})
        self.catalog.revoke("ipad")
        with self.assertRaises(PermissionError):
            await self.peer.handle(down | two)
        await self.peer.state()
        self.assertTrue(self.peer.ws.closed)
        await a.viewer.close()
        await b.viewer.close()
        self.assertEqual(b.status, "running")

    async def test_read_only(self):
        first, a = self.instance(self.a)
        second, b = self.instance(self.b)
        await self.reader.state()
        self.assertEqual(
            [r["id"] for r in self.reader.ws.messages[-1]["instances"]], [first]
        )
        with self.assertRaises(PermissionError):
            await self.watch(second, self.reader)
        one = await self.watch(first, self.reader)
        for op in ("focus", "start", "edit", "remove", "stop", "restart", "event"):
            with self.assertRaises(PermissionError):
                await self.reader.handle(dict(op=op, **one))
        await a.viewer.close()

    async def test_scale_and_pause(self):
        for n in range(2, 18):
            self.catalog.add(target(n))
        self.catalog.invite("all", "all", "control", list(self.catalog.slots()))
        peer = Peer(self.manager, Socket(), "all")
        pairs = [self.instance(slot) for slot in self.catalog.slots().values()]
        subscriptions = [await self.watch(key, peer) for key, i in pairs]
        await peer.handle(dict(op="focus", **subscriptions[0]))
        await peer.handle(dict(op="quality", height=144, fps=1, **subscriptions[1]))
        pairs[1][1].write.assert_called_with("video", height=144, fps=1, hardware=False)
        await peer.handle(dict(op="pause", **subscriptions[1]))
        self.assertEqual(len(peer.streams), 17)
        self.assertTrue(all(i.status == "running" for _, i in pairs))
        await asyncio.gather(*(s.close() for s in list(peer.streams.values())))

    def test_no_shell_or_system_keys(self):
        for pkg in ("x;reboot", "-p", "dev.app sh", "x\nY"):
            with self.assertRaises(ValueError):
                bridge("host", 0, pkg)
        for msg in (
            dict(kind="key", code=26, pressed=True),
            dict(kind="down", pointer=10, x=0, y=0),
            dict(kind="move", pointer=0, x=float("nan"), y=0),
            dict(kind="pad", axes=[0, 0, 0, 2]),
        ):
            with self.assertRaises(ValueError):
                event(msg)

    async def test_framing(self):
        reader = asyncio.StreamReader()
        reader.feed_data(b"\x00\x00\x00\x02{}\x00\x00\x00\x03abc\xff\xff\xff\xff")
        self.assertEqual(await read_packet(reader), ({}, b"abc"))
        with self.assertRaises(ValueError):
            await read_packet(reader)

    def test_unknown_metrics(self):
        data, prev = counters("MemTotal: 100 kB\ncpu 1 2 3 4\n", None)
        self.assertNotIn("cpu", data)
        self.assertNotIn("batteryC", data)
        data, _ = counters("cpu 3 2 3 6\n  temperature: 250\nsome avg10=2.5", prev)
        self.assertEqual((data["cpu"], data["psi"], data["batteryC"]), (50, 2.5, 25))
