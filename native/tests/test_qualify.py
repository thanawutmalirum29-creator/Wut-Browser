import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import av

from qualify import Capture, check_sample, read, ready, setup, stripe


class Evidence(unittest.IsolatedAsyncioTestCase):
    async def test_wait_for_resumed_activity_before_the_first_focus_touch(self):
        instance = SimpleNamespace(visible=True, targeted_input=True)
        with patch("qualify.read", new_callable=AsyncMock) as sample, patch(
            "qualify.asyncio.sleep", new_callable=AsyncMock
        ):
            sample.side_effect = [
                dict(launch="a", frames=11, resumed=1),
                dict(launch="a", frames=21, resumed=0),
                dict(launch="b", frames=21, resumed=1),
                dict(launch="b", frames=21, resumed=1),
                dict(launch="b", frames=31, resumed=1, focused=0),
            ]
            self.assertEqual((await ready(instance))["frames"], 31)

    def test_input_must_arrive_and_be_released_only_on_target(self):
        a = {"marker": "A", "launch": "a", "taps": 3, "keys": 0, "contacts": 0}
        b = {"marker": "B", "launch": "b", "keys": 0, "contacts": 0}
        down = dict(b, taps=1, contacts=2, keys=1)
        check_sample([a, b], [a, down], 1, True)
        check_sample([a, down], [a, dict(b, taps=1)])
        for bad in [
            [a, b],
            [dict(a, taps=4), down],
            [a, dict(down, keys=0)],
            [dict(a, launch="c"), down],
            [a, dict(down, marker="A")],
        ]:
            with self.assertRaises(AssertionError):
                check_sample([a, b], bad, 1, True)
        with self.assertRaises(AssertionError):
            check_sample([a, down], [a, down])

    def test_video_must_match_and_advance(self):
        frame = av.VideoFrame(72, 144, "gray")
        plane = frame.planes[0]
        mark = 0x1C1AB
        row = bytes(
            255 if (mark >> (x // 4)) & 1 else 0 for x in range(plane.line_size)
        )
        plane.update(row * frame.height)
        self.assertEqual(stripe(frame), mark)
        viewer = Capture(
            SimpleNamespace(visible=True, status="running", observed_error=None)
        )
        viewer.expected = mark
        with patch.object(viewer, "decoder") as decoder:
            decoder.decode.return_value = [frame]
            viewer.frame({}, b"a")
            self.assertTrue(viewer.live(viewer.last + 1))
            viewer.frame({}, b"a")
            self.assertFalse(viewer.live(viewer.changed + 6))
            viewer.expected ^= 1
            viewer.frame({}, b"b")
            self.assertFalse(viewer.live(viewer.last))
            self.assertEqual(viewer.frames, 2)

    async def test_partial_prefs_read(self):
        inst = SimpleNamespace(slot=SimpleNamespace(user=0, serial="test"))
        xml = b'<map><int name="contacts" value="1" /></map>'
        with patch("qualify.execute", new_callable=AsyncMock) as adb:
            adb.side_effect = [b"", xml]
            self.assertEqual(await read(inst), {"contacts": 1})
            self.assertEqual(adb.await_count, 2)

    async def test_never_exercise_an_unverified_apk(self):
        with (
            patch("qualify.execute", new_callable=AsyncMock) as adb,
            patch("qualify.provision") as approve,
        ):
            adb.return_value = b"package:/data/app/a;echo/base.apk"
            with self.assertRaises(ValueError):
                await setup("fixture:0")
            adb.side_effect = [b"package:/data/app/a/base.apk", b"other"]
            with (
                patch("pathlib.Path.read_bytes", return_value=b"owned"),
                self.assertRaises(ValueError),
            ):
                await setup("fixture:0")
            approve.assert_not_called()
