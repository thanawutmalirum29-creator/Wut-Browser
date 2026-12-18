import asyncio
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from host import Manager, Peer
from runtime import Catalog
from test_runtime import Socket, target


class Recovery(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.catalog = Catalog(":memory:")
        self.addCleanup(self.catalog.db.close)
        self.slot = target(0)
        self.catalog.add(self.slot)
        self.key = self.catalog.create(self.slot.id, "one", "")
        self.catalog.invite("viewer", "secret", "control", [self.slot.id])
        self.manager = Manager(self.catalog, None, recover_adb=True)
        self.peer = Peer(self.manager, Socket(), "secret")
        self.inst = self.manager.get(self.catalog.instances()[self.key])
        self.inst.status, self.inst.run = "disconnected", "old"
        self.inst.start = AsyncMock()
        self.inst.write, self.inst.stop = Mock(), AsyncMock()
        self.stream = SimpleNamespace(instance=self.inst, key=self.key, last=time.monotonic())

    async def recover(self):
        with patch("host.asyncio.sleep", new_callable=AsyncMock):
            self.peer.lost(self.stream)
            await asyncio.gather(*self.peer.recovering.values())

    @patch("host.execute", new_callable=AsyncMock)
    async def test_adb_online_during_guest_boot_does_not_consume_launch(self, adb):
        adb.side_effect = [RuntimeError(), b"", b"0", b"0", b"0", b"1\n"]
        await self.recover()
        self.assertEqual(adb.await_count, 6)
        self.inst.start.assert_awaited_once()
        self.inst.write.assert_not_called()

    @patch("host.execute", new_callable=AsyncMock)
    async def test_wait_for_device_then_one_open_without_input(self, adb):
        adb.side_effect = [RuntimeError(), b"offline", b"1\n"]
        await self.recover()
        self.assertEqual(adb.await_count, 3)
        adb.assert_awaited_with("adb", "-s", self.slot.serial, "shell", "getprop", "sys.boot_completed", timeout=3)
        self.inst.start.assert_awaited_once_with()
        self.inst.write.assert_not_called()
        self.inst.stop.assert_not_awaited()

    @patch("host.execute", new_callable=AsyncMock)
    async def test_bounded_and_no_retry_of_denied_start(self, adb):
        adb.return_value = b"unauthorized"
        await self.recover()
        self.assertEqual(adb.await_count, 7)
        self.inst.start.assert_not_awaited()
        adb.return_value = b"1"
        self.inst.start.side_effect = EOFError()
        await self.recover()
        self.inst.start.assert_awaited_once()

    @patch("host.execute", new_callable=AsyncMock)
    async def test_revocation_during_probe(self, adb):
        async def revoke(*args, **kwargs):
            self.catalog.revoke("viewer")
            return b"1"
        adb.side_effect = revoke
        await self.recover()
        adb.assert_awaited_once()
        self.inst.start.assert_not_awaited()

    @patch("host.execute", new_callable=AsyncMock)
    async def test_no_recovery_after_manual_change_crash_or_view_only(self, adb):
        for obj, field, value in [
            (self.inst, "status", "stopped"), (self.inst, "detaching", True),
            (self.inst, "observed_error", "crash"), (self.stream, "last", 0),
            (self.peer, "mode", "view"), (self.peer, "last", 0),
            (self.manager, "recover_adb", False), (self.peer.ws, "closed", True),
        ]:
            with patch.object(obj, field, value):
                await self.recover()
        self.peer.lost(self.stream)
        self.inst.run = "new"
        with patch("host.asyncio.sleep", new_callable=AsyncMock):
            await asyncio.gather(*self.peer.recovering.values())
        adb.assert_not_awaited()
        self.inst.start.assert_not_awaited()
