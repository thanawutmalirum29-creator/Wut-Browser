"""Check draft inventory, progress privacy and separation from release results."""
import io
from pathlib import Path
import unittest
from unittest.mock import patch

from android_matrix import REPO, draft_android, matrices
from android_progress import progress
import android_regression as api35
import android_shards as api37

ROOT = Path(__file__).resolve().parents[1]


class AndroidDevelopment(unittest.TestCase):
    def test_draft_only_on_same_repo_main_smoke(self):
        pr = {"draft": True, "base": {"ref": "main", "repo": {"full_name": REPO}},
              "head": {"repo": {"full_name": REPO}}}
        event = {"pull_request": pr}
        self.assertTrue(draft_android("pull_request", event, "smoke"))
        for kind in ("push", "workflow_dispatch"):
            self.assertFalse(draft_android(kind, event, "smoke"))
        for channel in ("preview", "stable"):
            self.assertFalse(draft_android("pull_request", event, channel))
        for update in ({"draft": False}, {"head": {"repo": {"full_name": "fork/test"}}},
                       {"base": {**pr["base"], "ref": "other"}}):
            self.assertFalse(draft_android("pull_request", {"pull_request": {**pr, **update}}, "smoke"))

    def test_only_draft_skips_the_two_continuous_jobs(self):
        isolated = [*api37.GROUPS, *api37.UPGRADES]
        for qualify in (True, False):
            self.assertEqual(matrices(True, qualify), dict(development=True, lanes=isolated, api35=list(api35.GROUPS)))
            self.assertEqual(matrices(False, qualify), dict(development=False, api35=["all"],
                             lanes=["canonical", *isolated] if qualify else ["canonical"]))

    def test_missing_or_substituted_case_fails_even_with_valid_selection_file(self):
        expected = api35.select("controls", ROOT)
        actual = {(r["class"], r["method"]): True for r in expected[:-1]}
        with patch.object(api35.gate, "read_json", return_value=expected), \
             patch.object(api35, "reparse", return_value=actual):
            with self.assertRaisesRegex(ValueError, "Wrong selection"):
                api35.verify_group(ROOT, "controls")
            actual[("test", "unrelated")] = True
            with self.assertRaisesRegex(ValueError, "Wrong selection"):
                api35.verify_group(ROOT, "controls")

    def test_coverage(self):
        for module, inventory in ((api35, api35.gate.regression_cases(ROOT)), (api37, api37.gate.source_cases(ROOT))):
            parts = module.partition(inventory)
            self.assertTrue(all(parts.values()))
            self.assertEqual(set.union(*parts.values()), inventory)
            self.assertEqual(sum(map(len, parts.values())), len(inventory))
        self.assertIn(api35.ACTIVITY, api35.partition(api35.gate.regression_cases(ROOT))["controls"])
        self.assertEqual(len(api35.select("all", ROOT)), len(api35.gate.regression_cases(ROOT)))

    def test_duplicate_group_or_missing_device_fails(self):
        with patch.dict(api35.GROUPS, duplicate=("GamingControlsDeviceTest",)), self.assertRaises(ValueError):
            api35.partition(api35.gate.regression_cases(ROOT))
        with self.assertRaises(ValueError):
            api35.verify_groups({}, "source", {})
        with self.assertRaises(ValueError):
            api35.select("unknown", ROOT)
        with self.assertRaises(ValueError):
            api37.validate_isolated("source", {}, {}, ROOT, {})

    def test_a_draft_cannot_stand_in_for_release(self):
        with patch.object(api35.gate, "read_json", return_value={"status":"passed", "finishedStage":"complete",
                "source":"source", "exitCode":0, "group":"controls", "lane":"api35-regression", "androidApi":35,
                "abi":"x86_64", "fullControlledSuite":False, "externalGameNavigation":False,
                "instrumentationTimeoutSeconds":1200, "appVersion":api35.gate.VERSION, "versionCode":api35.gate.CODE}):
            with self.assertRaisesRegex(SystemExit, "incomplete or belongs"):
                api35.gate.validate_api35_device(ROOT, "source")
        with patch.object(api37.gate, "validate_device", return_value={}), \
             patch.object(api37, "validate_isolated", return_value=({("test", "a"):True}, {})), \
             patch.object(api37, "reparse", return_value={("test", "b"):True}):
            with self.assertRaisesRegex(ValueError, "differ from canonical"):
                api37.compare("source", {}, ROOT, {})

    def test_stream_reports_only_safe_counts_and_suite_names(self):
        lines = []
        sample = (b"INSTRUMENTATION_STATUS: class=dev.wut.browser.BrowserDeviceTest\n"
                  b"INSTRUMENTATION_STATUS: numtests=3\n"
                  b"INSTRUMENTATION_STATUS: stream=::error::secret\n"
                  b"INSTRUMENTATION_STATUS_CODE: 1\n"
                  b"INSTRUMENTATION_STATUS_CODE: 0\n"
                  b"INSTRUMENTATION_STATUS_CODE: -3\n"
                  b"INSTRUMENTATION_STATUS_CODE: -2\n")
        progress(io.BytesIO(sample), lines.append)
        self.assertIn("running 1/3 · BrowserDeviceTest", lines[0])
        self.assertIn("33%", lines[1])
        self.assertIn("100% · finished 3/3 · 1 passed, 1 skipped, 1 failed", lines[-1])
        self.assertNotIn("secret", "".join(lines))
