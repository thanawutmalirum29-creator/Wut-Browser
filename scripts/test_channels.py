import unittest
from unittest.mock import patch

from cloud_evidence import DURATIONS, channel_for, remaining, stable_minutes, validate_report, workloads, require_release_measurements
from merge_evidence import REPO
from android_versions import VERSION


class Channels(unittest.TestCase):
    def test_only_the_ordered_input_trace_qualifies(self):
        identity = dict(sessionId="test", serverId="loopback")
        sample = dict(identity, connection="connected", frameWidth=320, frameHeight=240)
        report = dict(source="fixture", sha256={}, streams=1, minutes=0, channel="smoke",
                      browser="fixture", status="passed", phase="complete", identities=[identity],
                      recovery=dict(identity, interrupted=1, launches=1, frames=2),
                      survivors=[], stopped="test", durationMs=5000,
                      started="2026-01-01T00:00:00Z", finished="2026-01-01T00:00:06Z",
                      checkpoints=[
                          dict(elapsedMs=0, streams=[dict(sample, timestamp=0, framesDecoded=1, bytesReceived=1)]),
                          dict(elapsedMs=5000, streams=[dict(sample, timestamp=5000, framesDecoded=6, bytesReceived=626)]),
                      ],
                      totals=[dict(sessionId="test", frames=5, bytes=625, seconds=5, decodedFps=1, kbps=1)])

        def verify(commands):
            return validate_report(dict(report, inputs=[commands]), 1, 0, "fixture", {})

        prefix = ["tap", "key", "key", "down"]
        for moves in (1, 2, 3):
            self.assertEqual(verify(prefix + ["move"] * moves + ["up"])["streams"], 1)
        valid = prefix + ["move", "up"]
        for invalid in (["tap"] + valid, valid + ["up"], valid + ["keep"], prefix + ["up"],
                        ["tap", "down", "key", "key", "move", "up"],
                        prefix + ["move", "down", "up"], prefix + ["move", "key", "up"]):
            with self.subTest(commands=invalid), self.assertRaisesRegex(SystemExit, "input"):
                verify(invalid)

    def test_matrix_is_not_shared(self):
        self.assertEqual(remaining("preview"), [30, 60])
        self.assertEqual(remaining("stable"), [30, 60, 120])
        self.assertEqual(remaining("smoke"), [])
        for bad in ["", "prod", True, 90, "90"]:
            with self.assertRaises(SystemExit):
                workloads(bad)

    @patch("android_versions.VERSION", "0.5.3")
    @patch("android_versions.CODE", 29)
    @patch.dict(DURATIONS, stable=stable_minutes("0.5.3", 29))
    def test_only_053_uses_the_ten_minute_run(self):
        for version, code in [("0.5.2", 28), ("0.5.3", 30), ("0.5.4", 30)]:
            self.assertEqual(stable_minutes(version, code), (30, 60, 120))
        proof = [dict(streams=n, minutes=m) for n, m in workloads("stable")]
        self.assertEqual([(r["streams"], r["minutes"]) for r in proof],
                         [(1, 0), (2, 0), (4, 0), (6, 0), (8, 0), (8, 10)])
        report = dict(cloudPlay=proof, cloudEndurance="verified", baseChannel="stable", releaseChannel="stable")
        require_release_measurements(report)
        self.assertEqual(remaining("stable", proof), [])
        self.assertEqual(remaining("stable", proof[:-1]), [10])
        for bad in (dict(cloudEndurance="not_run"), dict(baseChannel="preview"), dict(cloudPlay=proof[:-1]),
                    dict(cloudPlay=proof[1:]), dict(cloudPlay=proof + proof[-1:]),
                    dict(cloudPlay=proof[:-1] + [dict(streams=4, minutes=10)]),
                    dict(cloudPlay=proof[:-1] + [dict(streams=8, minutes=m) for m in (30, 60, 120)])):
            with self.subTest(bad=bad), self.assertRaises(SystemExit):
                require_release_measurements(dict(report, **bad))

    @patch.dict(DURATIONS, stable=(30, 60, 120))
    def test_promotion_after_validation(self):
        proof = [dict(streams=s, minutes=m) for s, m in workloads("preview")]
        self.assertEqual(remaining("stable", proof), [120])
        self.assertEqual(remaining("preview", proof), [])
        for invalid in (proof[:-1], proof + proof[-1:], proof + [dict(streams=8, minutes=90)]):
            with self.assertRaises(SystemExit):
                remaining("stable", invalid)

    def test_short_stable_release_requires_all_measurements_and_accurate_status(self):
        with patch("android_versions.VERSION", "0.4.6"), patch("android_versions.CODE", 22):
            self.check_short_release("0.4.6")
        with patch("android_versions.VERSION", "0.5.7"), patch("android_versions.CODE", 33):
            self.check_short_release("0.5.7")
        with patch("android_versions.VERSION", "0.5.9"), patch("android_versions.CODE", 35):
            self.check_short_release("0.5.9")
        with patch("android_versions.VERSION", "0.6.3"), patch("android_versions.CODE", 39):
            self.check_short_release("0.6.3")
        with patch("android_versions.VERSION", "0.7.0"), patch("android_versions.CODE", 46):
            self.check_short_release("0.7.0")
        for version, code in (("0.5.6", 32), ("0.5.7", 34), ("0.5.8", 34),
                              ("0.5.9", 34), ("0.5.9", 36), ("0.6.0", 36), ("0.6.3", 38), ("0.6.4", 41), ("0.6.5", 41), ("0.6.6", 42), ("0.6.7", 43), ("0.6.8", 44), ("0.6.9", 45), ("0.7.1", 47)):
            with patch("android_versions.VERSION", version), patch("android_versions.CODE", code):
                with self.assertRaises(SystemExit):
                    require_release_measurements(self.short_report())

    def short_report(self):
        proof = [dict(streams=n, minutes=m) for n, m in workloads("smoke")]
        return dict(cloudPlay=proof, cloudEndurance="not_run", baseChannel="smoke", releaseChannel="stable")

    def check_short_release(self, version):
        report = self.short_report()
        proof = report["cloudPlay"]
        require_release_measurements(report)
        for bad in (dict(cloudPlay=proof[:-1]), dict(cloudPlay=proof + proof[:1]),
                    dict(cloudPlay=proof + [dict(streams=8, minutes=120)]),
                    dict(cloudEndurance="verified"), dict(baseChannel="preview"), dict(releaseChannel="preview")):
            with self.subTest(bad=bad), self.assertRaises(SystemExit):
                require_release_measurements(dict(report, **bad))
        for event, payload in [
            ("pull_request", {"pull_request": {"title": f"[qualify-shards] {version}", "head": {"repo": {"full_name": REPO}}}}),
            ("push", {"head_commit": {"message": f"[publish-stable-v{version}] ship"}}),
        ]:
            self.assertEqual(remaining(channel_for(event, payload)), [])

    def test_only_designated_sources(self):
        for marker, expected in [("preview", "smoke"), ("cloud", "stable")]:
            pr = {"title": f"[qualify-{marker}-v{VERSION}] candidate", "head": {"repo": {"full_name": REPO}}}
            self.assertEqual(channel_for("pull_request", {"pull_request": pr}), expected)
            pr["head"]["repo"]["full_name"] = "other/fork"
            self.assertEqual(channel_for("pull_request", {"pull_request": pr}), "smoke")
        for version, code in (("0.5.7", 33), ("0.5.8", 34), ("0.5.9", 35), ("0.6.3", 39), ("0.6.4", 40), ("0.5.9", 36), ("0.6.0", 36), ("0.6.3", 38), ("0.6.4", 41), ("0.6.5", 41), ("0.6.6", 42), ("0.6.7", 43), ("0.6.8", 44), ("0.6.9", 45), ("0.7.0", 46), ("0.7.1", 47)):
            with patch("android_versions.VERSION", version), patch("android_versions.CODE", code):
                for tier in ("preview", "stable"):
                    policy = channel_for("push", {"head_commit": {"message": f"[publish-{tier}-v{version}] ship"}})
                    full = tier == "stable" and (version, code) not in {("0.5.7", 33), ("0.5.9", 35), ("0.6.3", 39), ("0.6.4", 40), ("0.7.0", 46)}
                    self.assertEqual(policy, "stable" if full else "smoke")
                    self.assertEqual(remaining(policy), [30, 60, 120] if full else [])
        with self.assertRaises(SystemExit):
            channel_for("workflow_dispatch", {"inputs": {"channel": "preview"}})
        self.assertEqual(channel_for("workflow_dispatch", {"inputs": {"channel": "stable"}}), "stable")
        self.assertEqual(channel_for("workflow_dispatch", {"inputs": {"channel": "stable", "migration_only": "true"}}), "smoke")
