"""Offline verifier controls. Fixtures stay in memory or temporary directories."""
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import merge_evidence as m


class MergeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        repo = {"id": 1, "full_name": m.REPO}
        self.pr = dict(number=15, merged_at="2026-12-13T10:45:56Z", merge_commit_sha="main",
                       head=dict(repo=repo, sha="head"), base=dict(repo=repo, ref="main"))
        self.run = dict(id=12, repository=repo, head_repository=repo, status="completed", conclusion="success",
                        head_sha="head", event="pull_request", path=".github/workflows/ci.yml", run_attempt=1,
                        updated_at="2026-12-13T10:40:00Z")
        self.job = dict(name="evidence", run_id=12, run_attempt=1, head_sha="head", conclusion="success")
        self.data = dict(pr=15, commit="a"*40, run=12, attempt=1, workflow="ci", tree="tree", mode="test",
                         environment={"ImageVersion": "1"})
        self.commit = dict(tree={"sha": "tree"}, parents=[{"sha": "base"}, {"sha": "head"}])
        self.item = dict(id=123, name="source-1", expired=False, workflow_run=dict(
            head_sha="head", id=12, repository_id=1, head_repository_id=1))

    def verify(self, bad_digest=False, extra=None):
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr("source.json", json.dumps(self.data))
            if extra:
                z.writestr(extra, "test")
        self.item["digest"] = "sha256:" + hashlib.sha256(archive.getvalue()).hexdigest()
        if bad_digest:
            archive.write(b"changed")
        def download(cmd, stdout, **kwargs):
            self.assertTrue(cmd[-1].endswith("/123/zip"))
            stdout.write(archive.getvalue())
        results = [[self.pr], {"workflow_runs": [self.run]}, {"jobs": [self.job]},
                   {"artifacts": [self.item]}, self.commit]
        with patch.object(m, "api", side_effect=results), patch.object(m, "git", return_value="main\ntree"), \
             patch.object(m.subprocess, "run", download), tempfile.TemporaryDirectory() as tmp:
            return m.verify_pr("ci", "main", "tree", "base", {"ImageVersion": "1"}, Path(tmp))

    def test_matching_merge_with_distinct_head_and_tested_commits(self):
        evidence, tested = self.verify()
        self.assertEqual((evidence.run["id"], tested), (12, "a"*40))
        with self.assertRaises(ValueError):
            evidence.require_jobs(["device-tests"])

    def test_fail_closed(self):
        for target, key, value in [
            (self.run, "conclusion", "failure"), (self.run, "status", "in_progress"),
            (self.run, "head_sha", "stale"), (self.run, "event", "push"),
            (self.run, "head_repository", {"full_name": "fork"}),
            (self.run, "path", ".github/workflows/web.yml"), (self.run, "updated_at", "2027"),
            (self.job, "run_attempt", 2), (self.job, "conclusion", "skipped"),
            (self.item, "expired", True), (self.item["workflow_run"], "id", 13),
            (self.data, "environment", {}), (self.data, "mode", "pipeline"), (self.data, "pr", 14),
            (self.data, "tree", "other"), (self.commit["tree"], "sha", "other"),
            (self.commit["parents"][0], "sha", "old"), (self.pr, "merge_commit_sha", "stale")]:
            with self.subTest(key=key, value=value), patch.dict(target, {key: value}), self.assertRaises(ValueError):
                self.verify()
        with self.assertRaisesRegex(ValueError, "Corrupted"):
            self.verify(bad_digest=True)
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            self.verify(extra="../spoof")

    def test_scope(self):
        with patch.object(m, "git", return_value=".github/workflows/ci.yml\0"):
            self.assertTrue(m.pipeline_only("b"*40, "HEAD"))
        with patch.object(m, "git", return_value=".github/workflows/web.yml\0cloud/server.mjs\0"):
            self.assertFalse(m.pipeline_only("b"*40, "HEAD"))
        self.assertEqual(len(m.web_inventory("web")), 8)
        self.assertEqual(len(m.web_inventory("web-experiments")), 4)

    def test_outage_runs_tests(self):
        from contextlib import chdir
        (self.root / "event").write_text('{"before":"base"}')
        env = dict(GITHUB_EVENT_PATH="event", GITHUB_EVENT_NAME="push", GITHUB_SHA="main",
                   GITHUB_RUN_ID="5", GITHUB_RUN_ATTEMPT="1", GITHUB_STEP_SUMMARY="summary",
                   GITHUB_OUTPUT="output", GITHUB_REF="refs/heads/main")
        with chdir(self.root), patch.dict(m.os.environ, env), patch.object(m, "git", return_value="main\ntree"), \
             patch.object(m, "environment", side_effect=TimeoutError):
            m.plan("ci")
            self.assertIn("mode=test", Path("output").read_text())
