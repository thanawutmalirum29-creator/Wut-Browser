import subprocess
import unittest
from unittest.mock import patch

from performance import root_sample
from root_monitor import run, sample


class Monitor(unittest.TestCase):
    def test_only_known_nonnegative_metrics(self):
        self.assertEqual(
            root_sample(
                {"gpu": 20, "zramBytes": 4096, "visible": True, "pressure": False}
            ),
            {"gpu": 20, "zramBytes": 4096},
        )
        for bad in ({"gpu": 101}, {"gpu": True}, {"zramBytes": -1}, ["untrusted"]):
            self.assertEqual(root_sample(bad), {})

    @patch("root_monitor.subprocess.check_output")
    def test_read_only_modes(self, adb):
        adb.return_value = "wut-v1 4096 -\n"
        self.assertEqual(sample("device-a", True), {"zramBytes": 4096})
        command = adb.call_args.args[0]
        self.assertEqual(command[2], "device-a")
        self.assertNotIn("device-a", command[-1])
        self.assertTrue(command[-1].startswith("/system/xbin/su 0 sh -c "))
        adb.return_value = "wut-v1 - 37\n"
        self.assertEqual(sample("device-b"), {"gpu": 37})
        self.assertTrue(adb.call_args.args[0][-1].startswith("su -c "))
        adb.return_value = "user"
        with self.assertRaises(RuntimeError):
            run("device-b", True, True)
        self.assertEqual(adb.call_args.args[0][-1], "ro.build.type")
        adb.side_effect = subprocess.CalledProcessError(1, "adb")
        with self.assertRaises(subprocess.CalledProcessError):
            sample("device-c")
