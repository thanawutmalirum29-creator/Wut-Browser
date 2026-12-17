"""Exercise the PR policy without talking to GitHub or cancelling real jobs."""
from copy import deepcopy
import json
import os
from pathlib import Path
import tempfile
import textwrap
import unittest
from unittest.mock import patch

import impact as ci


class Scheduling(unittest.TestCase):
    def setUp(self):
        repo = {"full_name": ci.REPO}
        self.head, self.prev = "a" * 40, "b" * 40
        self.pr = dict(number=19, head=dict(sha=self.head, repo=repo, ref="feature/demo"),
                       base=dict(repo=repo, ref="main", sha="c"*40), title="[qualify-shards] check", state="open")
        self.run = dict(id=8, run_attempt=1, head_sha=self.prev, path=".github/workflows/ci.yml",
                        head_branch="feature/demo", event="pull_request", pull_requests=[self.pr],
                        repository=repo, head_repository=repo, status="in_progress", conclusion=None)
        self.plan = dict(repository=ci.REPO, run=9, attempt=1, workflow="ci", platform=None, pr=19,
                         before=self.pr["base"]["sha"], environment={"ImageVersion": "1"}, mode="test")
        self.jobs = [dict(name="evidence", status="completed", conclusion="success"),
                     dict(name="device-tests", status="in_progress", conclusion=None)]
        self.diff = {g: False for g in ("android", "host", "cloud", "linux", "windows")}

    def test_source_graph_handles_transitive_inputs_and_mode_changes(self):
        tree = ci.local_tree()
        def impacted(path):
            return {g for g, same in ci.compare_sources(tree, dict(tree, **{path: "new-content-or-mode"}),
                                                       (*self.diff, "web", "web-experiments")).items() if not same}
        self.assertEqual(impacted("app/src/main/java/dev/wut/browser/ui/BrowserScreen.kt"), {"android"})
        self.assertEqual(impacted("web/src/main.ts"), {"host", "cloud", "web", "windows", "linux"})
        self.assertEqual(impacted("app/src/main/assets/clock/source.js"), {"android", "host", "cloud", "web", "windows", "linux"})
        self.assertEqual(impacted("desktop/installer.nsh"), {"windows"})
        self.assertEqual(impacted("scripts/api35-regression-tests.sh"), {"android"})
        self.assertEqual(impacted("cloud/deploy/Direct.Caddyfile"), {"host", "web"})
        self.assertEqual(impacted("cloud/public/test/network-e2e.mjs"), {"host", "web"})
        self.assertIn("android", impacted("core/src/main/New.kt"))
        for path in ("app/src/main/assets/cloud/editor.js", "cloud/public/protocol.mjs", "cloud/runtime.mjs"):
            self.assertEqual(impacted(path), set(self.diff) | {"web"})
        self.assertEqual(impacted("web/package-lock.json"), {"web", "web-experiments", "host", "cloud", "linux", "windows"})
        self.assertEqual(impacted("unclassified-build-rule"), set(self.diff) | {"web", "web-experiments"})
        self.assertEqual(impacted("docs/HANDOVER_0.1.8.md"), set())
        self.assertEqual(impacted(".github/workflows/pr-retire.yml"), set())
        self.assertEqual(impacted(".github/workflows/ci.yml"), set(self.diff))
        self.assertEqual(impacted(".github/workflows/web.yml"), {"web"})
        self.assertEqual(impacted(".github/workflows/web-experiments.yml"), {"web-experiments"})

    def test_relative_import_crosses_boundaries_and_cycles_stop(self):
        self.assertIn("direct-client", ci.imports()["web-ui"])
        edges = {"android-ui": {"web-ui"}, "web-ui": {"android-ui"}}
        self.assertIn("web-ui", ci.closure("android", edges))

    def test_checkpoint_notes_do_not_invalidate_matching_product_inputs(self):
        tree = ci.local_tree()
        groups = (*self.diff, "web", "web-experiments")
        for path in ("AI_HANDOFF.md", "HANDOFF.md", "PROJECT_STATUS.md", "PROJECT_STATE.md"):
            with self.subTest(path=path):
                changes = ci.compare_sources(tree, dict(tree, **{path: "updated verified status"}), groups)
                self.assertTrue(all(changes.values()))
        for path in ("AGENTS.md", "AI_HANDOFF.mjs", "docs/RELEASE_NOTES.md", "scripts/merge_evidence.py"):
            with self.subTest(path=path):
                changes = ci.compare_sources(tree, dict(tree, **{path: "changed required input"}), groups)
                self.assertTrue(all(not matches for matches in changes.values()))

    def test_suite_hashes_pin_environment_configuration_and_artifact_digest(self):
        old = deepcopy(self.plan)
        ci.record_inputs(old, True)
        self.assertEqual(len(old["suites"]["android"]), 15)
        ci.record_inputs(self.plan)
        self.assertEqual(set(self.plan["suites"]["android"]), {"build", "android-app", "android-core",
                         "android-lint", "device-tests", "device-tests-api35-regression"})
        self.plan["environment"]["ImageVersion"] = "2"
        ci.record_inputs(self.plan, True)
        self.assertNotEqual(old["suites"]["host"], self.plan["suites"]["host"])
        self.assertNotEqual(ci.identity(old["suites"], {"digest": "a"}), ci.identity(old["suites"], {"digest": "b"}))

    def test_keep_mixed_untrusted_newer_and_non_pr_work(self):
        def eligible(run, matching=self.diff, jobs=self.jobs):
            return ci.can_retire(run, self.pr, self.plan, matching, jobs)
        self.assertTrue(eligible(self.run))
        for change in (dict(id=9), dict(id=12), dict(head_sha=self.head), dict(run_attempt=2),
                       dict(event="workflow_dispatch"), dict(event="push"), dict(event="workflow_run"),
                       dict(path=".github/workflows/release.yml"), dict(head_branch="main"),
                       dict(status="completed"), dict(pull_requests=[]), dict(head_repository=dict(full_name="fork"))):
            self.assertFalse(eligible(dict(self.run, **change)))
        for group in self.diff:
            self.assertFalse(eligible(self.run, dict(self.diff, **{group: True})))
        self.assertFalse(eligible(self.run, {}))
        self.assertFalse(eligible(self.run, jobs=self.jobs[:1]))
        for name in ("signing", "release", "unknown", "cloud-endurance-120"):
            self.assertFalse(eligible(self.run, jobs=self.jobs + [dict(name=name, status="queued", conclusion=None)]))

    def test_await_existing_stops_at_completion_or_attempt_change(self):
        record = {}
        with patch.object(ci.time, "sleep") as sleep, patch.object(ci, "api") as api:
            api.side_effect = [{"jobs": self.jobs}, dict(self.run, status="completed", conclusion="success")]
            result = ci.await_existing(self.run, self.pr, self.plan, "android", "evidence", True, record)
            self.assertEqual((result["conclusion"], record["await"]), ("success", "Await Existing"))
            sleep.assert_called_once()
            api.side_effect = [{"jobs": self.jobs}, dict(self.run, run_attempt=2)]
            with self.assertRaisesRegex(ValueError, "identity"):
                ci.await_existing(self.run, self.pr, self.plan, "android", "evidence", True, record)

    def test_search_active_work_without_passing_a_newer_failure(self):
        tree = ci.local_tree()
        different = dict(tree, **{"app/changed": "1"})
        failed = dict(self.run, id=7, status="completed", conclusion="failure")
        with patch.object(ci, "head_tree", side_effect=[different, tree, tree]) as lookup:
            result = ci.candidate([self.run, failed, dict(self.run, id=6)], "android", tree)
            self.assertEqual((result, lookup.call_count), (7, 2))

    def test_timeout_and_self_dependency_fall_back(self):
        with patch.object(ci, "api", return_value={"jobs": self.jobs}), patch.dict(ci.WAIT_SECONDS, android=0):
            for run in (self.run, dict(self.run, id=9), dict(self.run, id=10)):
                with self.assertRaises(ValueError):
                    ci.await_existing(run, self.pr, self.plan, "android", "evidence", True, {})

    def test_finished_jobs_do_not_wait_for_unrelated_work(self):
        jobs = self.jobs + [dict(name="cloud-host", status="completed", conclusion="success")]
        self.assertFalse(ci.pending(jobs, "host", False, "evidence"))
        self.assertTrue(ci.pending(jobs, "android", False, "evidence"))

    def test_changed_queued_work_fails_before_sleep(self):
        self.plan.update(schedule={"android": {}})
        with tempfile.TemporaryDirectory() as tmp, patch.object(ci, "ancestor"), patch.object(ci, "api") as api, \
                patch.object(ci, "head_tree", return_value={"app/missing": "changed"}), patch.object(ci.time, "sleep") as sleep:
            api.side_effect = [self.run, {"tree": {"sha": "old"}}]
            with self.assertRaisesRegex(ValueError, "inputs changed"):
                ci.origin(8, self.pr, self.plan, Path(tmp), "android", wait=True)
            sleep.assert_not_called()

    def test_bad_artifact_runs_only_affected_component(self):
        with patch.object(ci, "request", return_value=self.pr), patch.object(ci, "predecessors", return_value=[self.run]), \
                patch.object(ci, "retire_candidates", return_value=[]), patch.object(ci, "head_tree", return_value=ci.local_tree()), \
                patch.object(ci, "validate") as validate:
            def result(event, data, group, folder, **kwargs):
                if group == "android":
                    raise ValueError("Corrupted artifact")
                return {"run": 8}, {}
            validate.side_effect = result
            ci.decide({}, self.plan)
            self.assertEqual(set(self.plan["reused"]), {"cloud", "host"})
            self.assertEqual(self.plan["required"], {"android": "Corrupted artifact"})
            self.assertEqual(self.plan["schedule"]["android"]["action"], "Run")
            self.assertEqual(self.plan["mode"], "incremental")

    def test_successful_sibling_requires_every_job_and_no_verifier_failure(self):
        failed = dict(self.run, status="completed", conclusion="failure")
        rows = [dict(name=name, status="completed", conclusion="success", run_id=8,
                     run_attempt=1, head_sha=self.prev) for name in ("evidence", *ci.suites("android", True), "cloud-host")]
        rows[-1]["conclusion"] = "failure"
        with patch.object(ci, "api", return_value={"jobs": rows, "total_count": len(rows)}):
            self.assertTrue(ci.successful_group(failed, "android", True))
            self.assertFalse(ci.successful_group(failed, "host", False))
            self.assertFalse(ci.successful_group(failed, "windows", False))
            for change in (dict(head_sha=self.head), dict(run_attempt=2), dict(conclusion="skipped"),
                           dict(conclusion="failure"), dict(conclusion="cancelled"), dict(status="queued")):
                with patch.dict(rows[2], **change):
                    self.assertFalse(ci.successful_group(failed, "android", True))
            with patch.dict(rows[-1], name="verify-complete-evidence"):
                self.assertFalse(ci.successful_group(failed, "android", True))
            rows.pop()
            self.assertFalse(ci.successful_group(failed, "android", True))

    def test_draft_receipt_lists_only_the_jobs_actually_run(self):
        pr = dict(self.pr, draft=True, title="Change a tab")
        with patch.object(ci, "request", return_value=pr), patch.object(ci, "predecessors", return_value=[]):
            ci.decide({"pull_request": pr}, self.plan)
        self.assertEqual(set(self.plan["suites"]["android"]), set(ci.suites("android", development=True)))
        self.assertIn("device-api35-languages", self.plan["suites"]["android"])
        self.assertIn("device-api37-profile-upgrade", self.plan["suites"]["android"])

    def test_release_qualification_uses_the_current_version_and_continuous_checks(self):
        from android_versions import VERSION, BASELINE_VERSION
        for version, development in ((VERSION, False), (BASELINE_VERSION, True)):
            for marker in ("cloud", "preview"):
                with self.subTest(version=version, marker=marker):
                    pr = dict(self.pr, draft=True, title=f"[qualify-{marker}-v{version}] Android")
                    plan = deepcopy(self.plan)
                    with patch.object(ci, "request", return_value=pr), patch.object(ci, "predecessors", return_value=[]):
                        ci.decide({"pull_request": pr}, plan)
                    draft_only = development or marker == "preview"
                    expected = ci.suites("android", qualify=not draft_only, development=draft_only)
                    self.assertEqual(set(plan["suites"]["android"]), set(expected))
                    self.assertEqual("device-tests" in expected, not draft_only)

    def test_incomplete_parallel_jobs_cannot_satisfy_a_suite(self):
        failed = dict(self.run, status="completed", conclusion="failure")
        for group, required in (("cloud", {"cloud-play-1", "cloud-play-2", "cloud-play-3", "cloud-play-4"}),
                                ("android", {"android-app", "android-core", "android-lint", "build"})):
            names = ("evidence", *ci.suites(group), "cloud-host")
            self.assertTrue(required.issubset(names))
            rows = [dict(name=name, status="completed", conclusion="success", run_id=8, run_attempt=1,
                         head_sha=self.prev) for name in names]
            rows[-1]["conclusion"] = "failure"
            with patch.object(ci, "api", return_value={"jobs": rows, "total_count": len(rows)}):
                self.assertTrue(ci.successful_group(failed, group, False))
                for name in required:
                    with self.subTest(name=name), patch.dict(rows[names.index(name)], conclusion="skipped"):
                        self.assertFalse(ci.successful_group(failed, group, False))

    def test_failed_draft_device_keeps_only_independently_verified_siblings(self):
        failed = dict(self.run, status="completed", conclusion="failure")
        draft = ci.suites("android", development=True)
        self.assertNotIn("device-tests", draft)
        self.assertNotIn("device-tests-api35-regression", draft)
        self.assertEqual(len(draft), len(set(draft)))
        names = ["evidence", *draft, *ci.suites("cloud"), "cloud-host"]
        rows = [dict(name=name, status="completed", conclusion="success", run_id=8,
                     run_attempt=1, head_sha=self.prev) for name in names]
        broken = rows[names.index("device-api35-languages")]
        broken["conclusion"] = "failure"
        with patch.object(ci, "api", return_value={"jobs": rows, "total_count": len(rows)}):
            self.assertTrue(ci.successful_group(failed, "cloud", False))
            self.assertTrue(ci.successful_group(failed, "host", False))
            self.assertFalse(ci.successful_group(failed, "android", False))
            with patch.dict(rows[-1], conclusion="failure"):
                self.assertFalse(ci.successful_group(failed, "host", False))
            for unknown in ("verify-development-evidence", "device-api35-unknown"):
                with patch.dict(broken, name=unknown):
                    self.assertFalse(ci.successful_group(failed, "cloud", False))

    def test_failed_or_cancelled_source_never_reused(self):
        for status in ("failure", "cancelled", "timed_out"):
            with patch.object(ci, "ancestor"), patch.object(ci, "api", return_value=dict(
                    self.run, status="completed", conclusion=status)), self.assertRaisesRegex(ValueError, "Unsuccessful"):
                ci.origin(8, self.pr, self.plan, None, "android", wait=False)

    def test_isolated_write_guard_rechecks_head_path_and_attempt(self):
        # Exercise the exact checked-in guard with an empty candidate list and a fake API.
        script = Path(".github/workflows/pr-retire.yml").read_text().split("<<'PY'\n", 1)[1].rsplit("\n          PY", 1)[0]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "event.json")
            path.write_text(json.dumps({"pull_request": self.pr}))
            with patch.dict(os.environ, GITHUB_EVENT_PATH=str(path), GITHUB_RUN_ID="9",
                            GITHUB_REPOSITORY=ci.REPO, CANDIDATES="[]"):
                scope = {}
                exec(textwrap.dedent(script), scope)
        requests = []
        latest = dict(self.run, id=9, head_sha=self.head)
        live = deepcopy(self.pr)
        def api(path, post=False):
            if post:
                requests.append(path)
            elif path == "actions/runs/9":
                return latest
            elif path == "actions/runs/8":
                return self.run
            elif path == "pulls/19":
                return live
            elif path.startswith("compare/"):
                return dict(status="ahead", merge_base_commit={"sha": self.prev})
            else:
                return dict(jobs=self.jobs, total_count=len(self.jobs))
        scope["api"] = api
        self.jobs.append(dict(name="device-api37-published-source-migration", status="queued"))
        self.assertTrue(scope["retire"](8))
        for label in ("release", "publish", "signing", "deployment", "cloud-endurance-60",
                      "device-api37-published-source-migration-publish"):
            with patch.dict(self.jobs[-1], name=label):
                self.assertFalse(scope["retire"](8))
        for bad in (9, 10, "8", -1, True):
            self.assertFalse(scope["retire"](bad))
        for changes in (dict(run_attempt=2), dict(event="push"), dict(status="completed"),
                        dict(path=".github/workflows/release.yml")):
            with patch.dict(self.run, **changes):
                self.assertFalse(scope["retire"](8))
        live["head"]["sha"] = "e"*40
        self.assertFalse(scope["retire"](8))
        self.assertEqual(requests, ["actions/runs/8/cancel"])
