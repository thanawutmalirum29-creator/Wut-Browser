"""Offline verifier controls. Fixtures stay in memory or temporary directories."""
from contextlib import chdir, redirect_stdout
import copy
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import merge_evidence as m
import desktop_evidence as desktop
import release_assets


class ArtifactSizeTests(unittest.TestCase):
    def test_ci_device_bundle_has_a_separate_bounded_budget(self):
        for event in ("pull_request", "push", "workflow_dispatch"):
            run = dict(path=".github/workflows/ci.yml", event=event)
            m.check_artifact_size(run, "android-inputs", 1_593_964_870)
            m.check_artifact_size(run, "android-inputs", 1792 * 1024**2)
            for size in (0, 1792 * 1024**2 + 1):
                with self.assertRaisesRegex(ValueError, "Invalid artifact size"):
                    m.check_artifact_size(run, "android-inputs", size)
            for origin, name in [(run, "android-inputs-extra"), (run, "release-sign"),
                                 (dict(run, event="workflow_run"), "android-inputs"),
                                 (dict(run, path=".github/workflows/release.yml"), "android-inputs")]:
                with self.assertRaisesRegex(ValueError, "Invalid artifact size"):
                    m.check_artifact_size(origin, name, 1024**3 + 1)

    def test_only_signed_and_assembled_main_release_artifacts_get_larger_budgets(self):
        release = dict(path=".github/workflows/release.yml", head_branch="main", event="workflow_run")
        for name, limit in [("release-sign", 2048), ("release-assemble", 2560)]:
            for trigger in ("workflow_run", "workflow_dispatch"):
                run = dict(release, event=trigger)
                m.check_artifact_size(run, name, limit * 1024**2)
                for size in (0, limit * 1024**2 + 1):
                    with self.subTest(name=name, size=size, trigger=trigger), self.assertRaisesRegex(ValueError, "Invalid artifact size"):
                        m.check_artifact_size(run, name, size)
            for run, key in [(release, "release-validate"), (release, name + "-extra"),
                             (dict(release, path=".github/workflows/ci.yml"), name), (dict(release, head_branch="dev"), name),
                             (dict(release, event="pull_request"), name), ({}, name)]:
                m.check_artifact_size(run, key, 1024**3)
                with self.subTest(run=run, key=key), self.assertRaisesRegex(ValueError, "Invalid artifact size"):
                    m.check_artifact_size(run, key, 1024**3 + 1)


class UpdateCenterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for name in m.UPDATE_CENTER_SOURCES:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(name)
        (self.root / "web/production-web.json").write_text(json.dumps({"archive": "wut-web-0.3.5-static.zip"}))
        self.folder = self.root / "update-center-chromium"
        self.snapshot = self.folder / "stage-fixture"
        (self.snapshot / "channels").mkdir(parents=True)
        self.bundle = hashlib.sha256(b'{"owned":"stable"}').hexdigest()
        (self.snapshot / "channels" / (self.bundle + ".json")).write_bytes(b'{"owned":"stable"}')
        (self.snapshot / "index.html").write_text("owned launcher fixture")
        integrity = "sha256-" + m.base64.b64encode(bytes.fromhex(m.digest(self.snapshot / "index.html"))).decode()
        shell = dict(schema=1, base="/", build="a" * 24, assets=[dict(path="/", integrity=integrity)])
        worker = dict(build=shell["build"], channels={"stable": dict(version="0.3.5", sha256=self.bundle,
                      path="/channels/" + self.bundle + ".json")})
        (self.snapshot / "sw.js").write_text("const SHELL = " + json.dumps(worker) + ";\n")
        (self.snapshot / "shell-manifest.json").write_text(json.dumps(shell))
        files = [dict(path=p.relative_to(self.snapshot).as_posix(), bytes=p.stat().st_size, sha256=m.digest(p))
                 for p in self.snapshot.rglob("*") if p.is_file()]
        self.checks = self.root / "build-sha256.txt"
        self.checks.write_text("".join(item["sha256"] + "  dist/" + item["path"] + "\n" for item in files))
        sources = {path: m.digest(self.root / path) for path in m.UPDATE_CENTER_SOURCES}
        self.report = dict(schema=1, status="passed", sources=sources, sourcesAfter=copy.deepcopy(sources),
                           engines=[dict(engine="chromium", version="151", status="passed", pageErrors=[],
                                         steps=[dict(name=name, status="passed") for name in m.UPDATE_CENTER_STEPS])],
                           snapshot="stage-fixture", distribution=files, shell=shell,
                           stable=dict(version="0.3.5", bundleSha256=self.bundle))

    def verify(self, report=None, engine="chromium"):
        (self.folder / "report.json").write_text(json.dumps(report or self.report))
        with chdir(self.root):
            m.verify_update_center(self.folder, engine, self.checks)

    def test_real_inventory_and_all_selected_engines_are_accepted(self):
        for engine in m.ENGINES:
            self.report["engines"][0]["engine"] = engine
            self.verify(engine=engine)

    def test_incomplete_stale_or_wrong_channel_evidence_is_rejected(self):
        def replace(path, value):
            report = copy.deepcopy(self.report)
            target = report
            for key in path[:-1]:
                target = target[key]
            target[path[-1]] = value
            return report
        cases = [
            (("schema",), 2), (("status",), "running"), (("sources",), {}), (("sourcesAfter",), {}),
            (("engines",), []), (("engines", 0, "engine"), "firefox"),
            (("engines", 0, "version"), ""), (("engines", 0, "status"), "failed"),
            (("engines", 0, "pageErrors"), ["script failed"]),
            (("engines", 0, "steps"), self.report["engines"][0]["steps"][:-1]),
            (("engines", 0, "steps", 4, "status"), "skipped"),
            (("snapshot",), "../stage-fixture"), (("distribution",), []),
            (("distribution", 0, "path"), "../outside"), (("distribution", 0, "bytes"), -1),
            (("distribution", 0, "sha256"), "0" * 64), (("shell", "build"), "b" * 24),
            (("stable", "version"), "0.3.4"), (("stable", "bundleSha256"), "b" * 64),
        ]
        for path, value in cases:
            with self.subTest(path=path), self.assertRaises((ValueError, FileNotFoundError)):
                self.verify(replace(path, value))
        for key in ("engines", "distribution"):
            report = copy.deepcopy(self.report)
            report[key].append(copy.deepcopy(report[key][0]))
            with self.subTest(duplicate=key), self.assertRaises(ValueError):
                self.verify(report)

    def test_source_snapshot_and_workflow_build_must_still_match(self):
        self.verify()
        source = self.root / m.UPDATE_CENTER_SOURCES[0]
        source.write_text("changed harness")
        with self.assertRaisesRegex(ValueError, "source drift"):
            self.verify()
        source.write_text(m.UPDATE_CENTER_SOURCES[0])
        worker = self.snapshot / "sw.js"
        original = worker.read_bytes()
        worker.write_bytes(original + b"changed")
        with self.assertRaisesRegex(ValueError, "integrity"):
            self.verify()
        worker.write_bytes(original)
        extra = self.snapshot / "unreported.json"
        extra.write_text("{}")
        with self.assertRaisesRegex(ValueError, "inventory"):
            self.verify()
        extra.unlink()
        linked = self.snapshot / "outside.js"
        linked.symlink_to(source)
        with self.assertRaisesRegex(ValueError, "symlink"):
            self.verify()
        linked.unlink()
        self.checks.write_text("0" * 64 + "  dist/sw.js\n")
        with self.assertRaisesRegex(ValueError, "build mismatch"):
            self.verify()

    def test_rehashing_a_tampered_report_cannot_rebind_tested_assets(self):
        self.verify()
        launcher = self.snapshot / "index.html"
        launcher.write_text("modified after browser testing")
        entry = next(row for row in self.report["distribution"] if row["path"] == "index.html")
        entry.update(bytes=launcher.stat().st_size, sha256=m.digest(launcher))
        with self.assertRaisesRegex(ValueError, "shell asset integrity"):
            self.verify()

    def test_worker_must_pin_the_reported_stable_bundle(self):
        worker = self.snapshot / "sw.js"
        worker.write_text(worker.read_text().replace(self.bundle, "f" * 64))
        entry = next(row for row in self.report["distribution"] if row["path"] == "sw.js")
        entry.update(bytes=worker.stat().st_size, sha256=m.digest(worker))
        self.checks.write_text("".join(item["sha256"] + "  dist/" + item["path"] + "\n"
                                      for item in self.report["distribution"]))
        with self.assertRaisesRegex(ValueError, "worker pins another"):
            self.verify()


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
                         environment={"ImageVersion": "1"}, inputs=m.inputs("ci"), repository=m.REPO,
                         platform=None)
        self.commit = dict(tree={"sha": "tree"}, parents=[{"sha": "base"}, {"sha": "head"}])
        self.item = dict(id=123, name="source-1", expired=False, workflow_run=dict(
            head_sha="head", id=12, repository_id=1, head_repository_id=1))

    def verify(self, bad_digest=False, extra=None, platform=None):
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
        results = [[self.pr], {"workflow_runs": [self.run]}, {"jobs": [self.job], "total_count": 1},
                   {"artifacts": [self.item], "total_count": 1}, self.commit]
        with patch.object(m, "api", side_effect=results), patch.object(m, "git", return_value="main\ntree"), \
             patch.object(m.subprocess, "run", download), tempfile.TemporaryDirectory() as tmp:
            return m.verify_pr("ci", "main", "tree", "base", {"ImageVersion": "1"}, Path(tmp), platform)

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
            (self.data, "repository", "other/project"), (self.data, "platform", "linux"),
            (self.data, "run", 2), (self.data, "attempt", 2), (self.data, "inputs", {}),
            (self.data, "environment", {}), (self.data, "mode", "pipeline"), (self.data, "pr", 14),
            (self.data, "tree", "other"), (self.commit["tree"], "sha", "other"),
            (self.commit["parents"][0], "sha", "old"), (self.pr, "merge_commit_sha", "stale")]:
            with self.subTest(key=key, value=value), patch.dict(target, {key: value}), self.assertRaises(ValueError):
                self.verify()
        with self.assertRaisesRegex(ValueError, "Corrupted"):
            self.verify(bad_digest=True)
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            self.verify(extra="../spoof")

    def test_unit_inventory_includes_backtick_names_and_both_modules(self):
        from importlib import import_module
        gate = import_module("verify-release-evidence")
        for component in ("app", "core"):
            source = self.root / component / "src/test"
            source.mkdir(parents=True)
            (source / "TabTest.kt").write_text(
                "package dev.wut\nclass TabTest { @Test fun first() {} @Test fun `two tabs`() {} }")
            folder = self.root / "reports" / component
            folder.mkdir(parents=True)
            report = folder / "TEST-TabTest.xml"
            first = '<testcase classname="dev.wut.TabTest" name="first"/>'
            both = first + '<testcase classname="dev.wut.TabTest" name="two tabs"/>'
            report.write_text(f"<testsuite>{both}</testsuite>")
        gate.validate_units(self.root / "reports", self.root)
        for bad in (first, both.replace("two tabs", "wrong"), both + first,
                    both.replace('/>', '><skipped/></testcase>')):
            report.write_text(f"<testsuite>{bad}</testsuite>")
            with self.assertRaises((ValueError, SystemExit)):
                gate.validate_units(self.root / "reports", self.root)

    def test_scope(self):
        with patch.object(m, "git", return_value=".github/workflows/ci.yml\0"):
            self.assertTrue(m.pipeline_only("b"*40, "HEAD"))
        with patch.object(m, "git", return_value=".github/workflows/web.yml\0cloud/server.mjs\0"):
            self.assertFalse(m.pipeline_only("b"*40, "HEAD"))
        self.assertEqual(len(m.web_inventory("web")), 8)
        self.assertEqual(len(m.web_inventory("web-experiments")), 4)

    def test_outage_runs_tests(self):
        (self.root / "event").write_text('{"before":"base"}')
        env = dict(GITHUB_EVENT_PATH="event", GITHUB_EVENT_NAME="push", GITHUB_SHA="main",
                   GITHUB_REPOSITORY=m.REPO, GITHUB_RUN_ID="5", GITHUB_RUN_ATTEMPT="1", GITHUB_STEP_SUMMARY="summary",
                   GITHUB_OUTPUT="output", GITHUB_REF="refs/heads/main")
        with chdir(self.root), patch.dict(m.os.environ, env), patch.object(m, "git", return_value="main\ntree"), \
             patch.object(m, "inputs", return_value={}), patch.object(m, "environment", side_effect=TimeoutError):
            with redirect_stdout(io.StringIO()):
                m.plan("ci")
            self.assertIn("mode=test", Path("output").read_text())

    def test_desktop_receipts_are_lane_and_dependency_bound(self):
        for platform in m.DESKTOP:
            with self.subTest(platform=platform):
                self.item["name"] = f"source-{platform}-1"
                inputs = m.inputs("ci", platform)
                self.data.update(platform=platform, inputs=inputs)
                self.verify(platform=platform)
                for path in ("desktop/package-lock.json", "desktop/electron-builder.yml",
                             ".github/workflows/ci.yml", "app/src/main/assets/cloud/network.json"):
                    with patch.dict(inputs, {path: "changed"}), self.assertRaises(ValueError):
                        self.verify(platform=platform)
                with self.assertRaises(ValueError):
                    self.verify(platform=platform, bad_digest=True)
                with self.assertRaises(ValueError):
                    self.verify(platform="windows" if platform == "linux" else "linux")

    def test_desktop_os_environment_and_reviewed_tools(self):
        for platform in m.DESKTOP:
            env = dict(RUNNER_OS=platform.title(), RUNNER_ARCH="X64", ImageOS="os", ImageVersion="rev",
                       node="v24.24.0", npm="npm", java="openjdk 21.0.13", browser="path", chrome="browser")
            desktop.validate_environment(platform, env)
            for key in env:
                with self.subTest(platform=platform, key=key), patch.dict(env, {key: ""}), self.assertRaises(ValueError):
                    desktop.validate_environment(platform, env)

    def test_missing_desktop_launch_or_stale_attempt_rejected(self):
        evidence, _ = self.verify()
        job = dict(self.job, name="desktop-windows", steps=[dict(name="Launch and verify both installers",
                                                               conclusion="success")])
        evidence.jobs.append(job)
        evidence.require_steps(job["name"], ["Launch and verify both installers"])
        with patch.dict(job["steps"][0], conclusion="skipped"), self.assertRaises(ValueError):
            evidence.require_steps(job["name"], ["Launch and verify both installers"])
        with patch.dict(job, run_attempt=2), self.assertRaises(ValueError):
            evidence.require_steps(job["name"], ["Launch and verify both installers"])
        with self.assertRaises(ValueError):
            evidence.require_steps(job["name"], ["Exercise native tabs, host and failover"])
        with self.assertRaises(ValueError):
            desktop.stage_release(evidence, "head", self.root)

    def test_desktop_plan_reuses_full_evidence_or_runs_all_tests(self):
        from unittest.mock import Mock
        for platform in m.DESKTOP:
            for publish, failed in ((False, False), (True, False), (False, True)):
                message = "[publish-stable-v0.5.0] release" if publish else "fix"
                (self.root / "event").write_text(json.dumps({"before": "base", "head_commit": {"message": message}}))
                env = dict(GITHUB_EVENT_PATH="event", GITHUB_EVENT_NAME="push", GITHUB_SHA="main",
                           GITHUB_REPOSITORY=m.REPO, GITHUB_RUN_ID="5", GITHUB_RUN_ATTEMPT="1",
                           GITHUB_STEP_SUMMARY="summary", GITHUB_OUTPUT="output", GITHUB_REF="refs/heads/main")
                evidence = Mock(run={"id": 12}, attempt=1, downloaded={})
                with self.subTest(platform=platform, publish=publish, failed=failed), chdir(self.root), \
                     patch.dict(m.os.environ, env), patch.object(m, "git", return_value="main\ntree"), \
                     patch.object(m, "inputs", return_value={}), patch.object(m, "environment", return_value={"os": platform}), \
                     patch("impact.record_inputs"), patch.object(m, "verify_pr", return_value=(evidence, "tested")), \
                     patch.object(desktop, "verify_desktop", side_effect=ValueError if failed else None) as validate:
                    Path("output").write_text("")
                    with redirect_stdout(io.StringIO()):
                        m.plan("ci", platform)
                    validate.assert_called_once()
                    data = json.loads(Path("source.json").read_text())
                    self.assertEqual("test" if failed else "reuse", data["mode"])
                    self.assertIn("packages=" + str(publish or failed).lower(), Path("output").read_text().splitlines())
                    self.assertEqual(data.get("origin"), None if failed else [12, 1, "tested"])

    def test_node_test_inventory_rejects_skips_duplicates_and_wrong_files(self):
        with chdir(self.root):
            Path("sample.test.cjs").write_text("test('required', () => {})\n")
            example = '<testcase file="D:\\a\\project\\sample.test.cjs" name="required"></testcase>'
            path = Path("sample.xml")
            for specimen in (example, "", example + example, example.replace("required", "other"),
                             example.replace("</testcase>", "<skipped/></testcase>"),
                             example.replace("sample", "unrelated")):
                path.write_text(f"<testsuites>{specimen}</testsuites>")
                if specimen == example:
                    self.assertEqual(desktop.validate_node(path, ("*.test.cjs",)), 1)
                else:
                    with self.assertRaises(ValueError):
                        desktop.validate_node(path, ("*.test.cjs",))

    def test_release_requires_one_matching_draft_and_all_uploaded_digests(self):
        asset = dict(name="file", digest="sha256:demo", size=123, state="uploaded")
        row = dict(id=2, tag_name=release_assets.TAG, draft=True, target_commitish="main", assets=[asset])
        expected = {"file": asset["digest"]}
        self.assertEqual(release_assets.verify_draft([row], "main", expected), 2)
        for rows in ([], [row, row], [dict(row, draft=False)], [dict(row, target_commitish="other")],
                     [dict(row, assets=[])], [dict(row, assets=[asset, asset])]):
            with self.assertRaises(ValueError):
                release_assets.verify_draft(rows, "main", expected)
        for key, value in (("digest", "changed"), ("state", "pending"), ("size", 0)):
            with patch.dict(asset, {key: value}), self.assertRaises(ValueError):
                release_assets.verify_draft([row], "main", expected)
