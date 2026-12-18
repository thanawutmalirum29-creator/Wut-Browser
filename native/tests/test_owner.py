import asyncio
import unittest
from unittest.mock import AsyncMock, patch

from budget import Admission, Budget
from profiles import CREATE, create_command, prepare
from runtime import Instance
from test_runtime import target


class Owner(unittest.IsolatedAsyncioTestCase):
    def test_limits(self):
        limit = Budget(displays=3, fps=10, height=480, reserveMiB=128, zramMiB=256)
        self.assertEqual(limit.quality(720, 30, {}), (480, 10))
        self.assertEqual(limit.quality(144, 1, {"gpu": 100}), (144, 1))
        for metrics in [{"gpu": 95}, {"zramBytes": 256 << 20}, {"freeKiB": 127 << 10}]:
            self.assertEqual(limit.quality(720, 30, metrics), (240, 5))
        for bad in [{"fps": 7}, {"height": -1}, {"displays": 0}, {"reserveMiB": True}]:
            with self.assertRaises(ValueError):
                Budget(**bad)

    @patch("budget.execute", new_callable=AsyncMock)
    async def test_concurrent_limit_and_release_on_failure(self, adb):
        a, b, c = [Instance(target(n), None) for n in range(3)]
        live = dict(enumerate((a, b, c)))
        for inst in live.values():
            inst.start = AsyncMock()
        policy = Admission({a.slot.host: Budget(displays=1, reserveMiB=64)})
        gate = asyncio.Event()
        async def free(*args, **kwargs):
            await gate.wait()
            return b"MemAvailable: 20000 kB"
        adb.side_effect = free
        pending = asyncio.create_task(policy.start(a, live, lambda: True))
        await asyncio.sleep(0)
        with self.assertRaises(ValueError):
            await policy.start(b, live, lambda: True)
        await policy.start(c, live, lambda: True)
        gate.set()
        with self.assertRaises(ValueError):
            await pending
        a.start.assert_not_awaited()
        c.start.assert_awaited_once()
        adb.side_effect = None
        adb.return_value = b"MemAvailable: 200000 kB"
        with self.assertRaises(PermissionError):
            await policy.start(b, live, lambda: False)
        await policy.start(b, live, lambda: True)
        b.start.assert_awaited_once()

    @patch("profiles.execute", new_callable=AsyncMock)
    async def test_only_create_may_request_su(self, adb):
        for mode in ("shell", "su", "aosp"):
            adb.reset_mock()
            adb.side_effect = [b"2000", b"0"] + ([b"userdebug"] if mode == "aosp" else []) + [
                b"package:dev.wut.fixture", b"UserInfo{0:owner:13}",
                b"Success: created user id 10", b"UserInfo{0:owner:13}\nUserInfo{10:test:30}",
                b"Success", b"Success", b"package:dev.wut.fixture",
            ]
            self.assertEqual(await prepare("desk", "dev.wut.fixture", mode), 10)
            calls = [x.args[-1] for x in adb.await_args_list if CREATE in x.args[-1]]
            self.assertEqual(calls, [create_command(mode)])
            self.assertNotIn("dev.wut.fixture", calls[0])
            self.assertEqual(sum("su " in x.args[-1] for x in adb.await_args_list), int(mode != "shell"))

    @patch("profiles.execute", new_callable=AsyncMock)
    async def test_refuse_unsafe_or_ambiguous_profiles(self, adb):
        for pkg in ("bad;cmd", "x.y z", "dev.wut.browser"):
            with self.assertRaises(ValueError):
                await prepare("desk", pkg)
        adb.assert_not_awaited()
        adb.side_effect = [b"2000", b"0", b"user"]
        with self.assertRaises(ValueError):
            await prepare("desk", "dev.wut.fixture", "aosp")
        adb.side_effect = [b"2000", b"0", b"package:dev.wut.fixture",
                           b"UserInfo{0:o:1}\nUserInfo{10:p:1}", b"Success: created user id 10"]
        with self.assertRaises(RuntimeError):
            await prepare("desk", "dev.wut.fixture")
        self.assertFalse(any("install-existing" in call.args for call in adb.await_args_list))
