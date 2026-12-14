import unittest

from cloud_evidence import channel_for, remaining, workloads
from merge_evidence import REPO


class Channels(unittest.TestCase):
    def test_matrix_is_not_shared(self):
        self.assertEqual(remaining("preview"), [30, 60])
        self.assertEqual(remaining("stable"), [30, 60, 120])
        self.assertEqual(remaining("smoke"), [])
        for bad in ["", "prod", True, 90, "90"]:
            with self.assertRaises(SystemExit):
                workloads(bad)

    def test_promotion_after_validation(self):
        proof = [dict(streams=s, minutes=m) for s, m in workloads("preview")]
        self.assertEqual(remaining("stable", proof), [120])
        self.assertEqual(remaining("preview", proof), [])
        for invalid in (proof[:-1], proof + proof[-1:], proof + [dict(streams=8, minutes=90)]):
            with self.assertRaises(SystemExit):
                remaining("stable", invalid)

    def test_only_designated_sources(self):
        for marker, expected in [("preview", "preview"), ("cloud", "stable")]:
            pr = {"title": "[qualify-" + marker + "-v0.2.1] candidate", "head": {"repo": {"full_name": REPO}}}
            self.assertEqual(channel_for("pull_request", {"pull_request": pr}), expected)
            pr["head"]["repo"]["full_name"] = "other/fork"
            self.assertEqual(channel_for("pull_request", {"pull_request": pr}), "smoke")
        for tier in ("preview", "stable"):
            self.assertEqual(channel_for("push", {"head_commit": {"message": f"[publish-{tier}-v0.2.1] ship"}}), tier)
            self.assertEqual(channel_for("workflow_dispatch", {"inputs": {"channel": tier}}), tier)
        self.assertEqual(channel_for("workflow_dispatch", {"inputs": {"channel": "stable", "migration_only": "true"}}), "smoke")
