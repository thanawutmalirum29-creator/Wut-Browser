"""Offline negative controls. No network, signing operation or real release is performed."""
import hashlib
import io
import json
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import release_pipeline as pipeline


class SignedUpgradeKeyboard(unittest.TestCase):
    def test_compact_host_requires_exact_url_and_native_toolbar(self):
        from xml.etree import ElementTree as ET
        harness = pipeline.import_module("signed-upgrade-smoke")
        device = harness.Device.__new__(harness.Device)
        tree = ET.Element("hierarchy")
        attrs = {"package": harness.PACKAGE, "bounds": "[1,1][50,50]", "enabled": "true"}
        page = ET.SubElement(tree, "node", dict(attrs, **{"class": "android.webkit.WebView"}))
        ET.SubElement(page, "node", dict(attrs, text="Read marker"))
        ET.SubElement(page, "node", dict(attrs, text=harness.FIXTURE_HOST))
        address = ET.SubElement(tree, "node", dict(attrs, text=harness.FIXTURE_HOST))
        with self.assertRaises(RuntimeError):
            device.fixture_view(tree)
        device.verified_address = harness.FIXTURE + "?other"
        with self.assertRaises(RuntimeError):
            device.fixture_view(tree)
        device.verified_address = harness.FIXTURE
        self.assertIs(page, device.fixture_view(tree))
        tree.remove(address)
        with self.assertRaises(RuntimeError):
            device.fixture_view(tree)

    def test_saved_fixture_selected_once_after_each_cold_launch(self):
        from xml.etree import ElementTree as ET
        harness = pipeline.import_module("signed-upgrade-smoke")
        device = harness.Device.__new__(harness.Device)
        tree = ET.Element("hierarchy")
        tab = ET.SubElement(tree, "node", {"package": harness.PACKAGE, "text": harness.FIXTURE_TITLE,
                                           "class": "android.widget.TextView", "bounds": "[353,1500][772,1542]"})
        device.last_xml = ET.tostring(tree, encoding="unicode")
        device.tree = lambda: ET.fromstring(device.last_xml)
        actions = []
        device.snapshot = lambda phase, refresh: actions.append((phase, refresh))
        device.adb = lambda *args: actions.append(args)
        for phase in ("baseline-blank", "candidate-blank"):
            device.select_saved_fixture(phase)
        tap = ("shell", "input", "tap", 562, 1521)
        self.assertEqual(actions, [("baseline-blank", False), tap, ("candidate-blank", False), tap])
        for change in ({"package": "other.app"}, {"text": "New tab"}, {"bounds": "[0,0][0,0]"}):
            with patch.dict(tab.attrib, change), self.assertRaises(RuntimeError):
                device.saved_fixture_tab(tree)
        extra = ET.SubElement(tree, "node", dict(tab.attrib))
        with self.assertRaises(RuntimeError):
            device.saved_fixture_tab(tree)
        extra.set("class", "android.webkit.WebView")
        extra.set("text", "")
        with self.assertRaisesRegex(RuntimeError, "automatically"):
            device.saved_fixture_tab(tree)

    def test_keyboard_reopened_by_scroll_must_clear_before_one_write(self):
        from importlib import import_module
        from xml.etree import ElementTree as ET

        harness = import_module("signed-upgrade-smoke")
        device = harness.Device.__new__(harness.Device)
        marker = "signed-upgrade-" + "a" * 32
        stores = dict.fromkeys(harness.STORAGE_KEYS, marker)

        def node(parent, kind, text, bounds, description=""):
            return ET.SubElement(parent, "node", {
                "package": harness.PACKAGE, "text": text, "content-desc": description,
                "class": "android." + kind, "bounds": bounds, "enabled": "true", "clickable": "true",
            })

        def frame(covered=False, clipped=False, written=False):
            root = ET.Element("hierarchy")
            if covered:
                node(root, "view.View", "", "[300,840][340,880]", "System keyboard")
                node(root, "view.View", "", "[420,840][460,880]", "Hide")
            else:
                node(root, "widget.EditText", harness.FIXTURE, "[0,850][500,900]")
            page = node(root, "webkit.WebView", "", "[0,50][500,800]")
            node(page, "widget.EditText", marker, "[50,340][260,420]")
            node(page, "widget.Button", "Write local storage, cookie, IndexedDB, cache",
                 "[60,770][440,800]" if clipped else "[60,460][440,540]")
            node(page, "widget.Button", "Read marker", "[30,620][230,690]")
            node(page, "widget.TextView", json.dumps(stores) if written else "Not read yet.", "[20,710][220,790]")
            return root

        sequence = iter([frame(covered=True), frame(clipped=True), frame(covered=True), frame(), frame(written=True)])
        device.tree = lambda: next(sequence)
        actions = []
        device.adb = lambda *args: actions.append(args[2])
        device.tap = lambda target: actions.append(device.text(target))
        device.snapshot = lambda phase, refresh: actions.append(phase)
        with patch.object(harness.time, "sleep"):
            self.assertEqual(device.seed_write(marker), stores)
        self.assertEqual(actions, ["Hide", "swipe", "Hide", "before-seed-write",
                                   "Write local storage, cookie, IndexedDB, cache", "seed-write-completed"])


class Checkpoints(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path = Path(self.folder.name)
        self.ctx = dict(run=17, source="a" * 40, tree="b" * 40, ci=8, channel="stable", runner="test-image")
        repo = {"full_name": pipeline.REPO, "id": 11}
        self.run = dict(id=17, run_attempt=2, repository=repo, head_repository=repo, head_sha=self.ctx["source"],
                        head_branch="main", path=".github/workflows/release.yml", event="workflow_run")
        self.jobs = {1: [], 2: []}
        self.artifacts, self.archives, self.links = [], {}, {}
        for stage in ("source", "validate", "package", "build", "sign"):
            self.add_stage(stage, 1)
        self.jobs[1].append(dict(self.jobs[1][-1], name="upgrade", conclusion="failure"))

    def add_stage(self, stage, attempt, *, change=None):
        stage_id = len(self.artifacts) + 1
        self.jobs[attempt].append(dict(name=stage, run_id=17, id=stage_id, head_sha=self.ctx["source"],
                                       conclusion="success", run_attempt=attempt))
        parents = {k: self.links[k] for k in pipeline.dependency_names(stage)}
        payload = b"test-only body"
        body = dict(stage=stage, context=self.ctx, attempt=attempt, parents=parents,
                    files={"output": hashlib.sha256(payload).hexdigest()},
                    tested=[["ci", 8, 1, self.ctx["source"], "push"]])
        body.update(change or {})
        archive = io.BytesIO()
        with ZipFile(archive, "w") as z:
            z.writestr("receipt.json", json.dumps(body))
            z.writestr("output", payload)
        self.archives[stage_id] = archive.getvalue()
        digest = "sha256:" + hashlib.sha256(self.archives[stage_id]).hexdigest()
        self.artifacts.append(dict(name=f"release-{stage}-{attempt}", id=stage_id, digest=digest,
                                   expired=False, workflow_run=dict(id=17, repository_id=11,
                                   head_repository_id=11, head_sha=self.ctx["source"])))
        self.links[stage] = dict(job=stage_id, artifact=stage_id, digest=digest, attempt=attempt)

    def lookup(self, path):
        if path.endswith("/attempts/1"):
            return dict(self.run, run_attempt=1, status="completed")
        return self.run

    def restore(self, stage="upgrade", **changes):
        def api(url):
            if "/attempts/" in url:
                jobs = self.jobs[int(url.split("/attempts/")[1].split("/")[0])]
                return dict(jobs=jobs, total_count=len(jobs))
            return dict(artifacts=self.artifacts, total_count=len(self.artifacts))

        def download(args, **kwargs):
            item = int(args[-1].split("/")[-2])
            kwargs["stdout"].write(self.archives[item])

        with (tempfile.TemporaryDirectory(dir=self.path) as tmp,
              patch.object(pipeline, "INPUT", Path(tmp)),
              patch.object(pipeline, "api", side_effect=self.lookup),
              patch("merge_evidence.api", side_effect=api),
              patch("merge_evidence.subprocess.run", side_effect=download)):
            return pipeline.restore(stage, dict(self.ctx, **changes), 2)

    def test_workflow_edges_match_checkpoint_dependencies(self):
        workflow = Path(".github/workflows/release.yml").read_text().split("\njobs:\n")[1]
        jobs = re.findall(r"^  (\w+):\n(?:    if: .*\n)?(?:    needs: \[(.+?)\]\n)?", workflow, flags=re.M)
        self.assertEqual({name: tuple(filter(None, needs.split(", "))) for name, needs in jobs}, pipeline.NEEDS)
        self.assertEqual(pipeline.dependency_names("post"), set(pipeline.NEEDS) - {"post"})

    def test_upgrade_retry_uses_identical_signed_bytes(self):
        self.assertEqual(self.restore()[0], self.links)
        self.add_stage("upgrade", 2)
        self.assertEqual(self.restore("assemble")[0], self.links)

    def carried(self):
        self.run["run_started_at"] = "2026-12-14T06:08:40Z"
        job = self.jobs[1][-2]
        job.update(started_at="2026-12-14T06:00:06Z", completed_at="2026-12-14T06:00:57Z",
                   runner_id=81, runner_name="hosted", steps=[{"name": "sign", "conclusion": "success"}])
        copy = dict(job, run_attempt=2, id=9999)
        self.jobs[2].append(copy)
        return copy

    def test_carried_success_resolves_the_original_signed_receipt(self):
        self.carried()
        self.assertEqual(self.restore()[0], self.links)

    def test_never_fallback_after_a_changed_rerun(self):
        job = self.carried()
        for change in ({"steps": []}, {"runner_id": 99}, {"runner_name": "different"},
                       {"completed_at": self.run["run_started_at"]}, {"conclusion": "failure"}):
            with self.subTest(change=change), patch.dict(job, change), self.assertRaises(ValueError):
                self.restore()
        self.artifacts.append(dict(self.artifacts[-1], id=55, name="release-sign-2", expired=True))
        with self.assertRaisesRegex(ValueError, "expired"):
            self.restore()

    def test_wrong_source_tree_runner_channel_or_ci(self):
        for key in ("source", "tree", "runner", "channel", "ci"):
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.restore(**{key: "changed"})

    def test_replaced_parent_blocks_old_upgrade(self):
        self.add_stage("upgrade", 2)
        self.add_stage("sign", 2)
        with self.assertRaisesRegex(ValueError, "altered upgrade"):
            self.restore("assemble")

    def test_missing_mutated_expired_or_untrusted_artifact(self):
        for change in ({"expired": True}, {"name": "release-other-1"}, {"digest": "sha256:" + "1" * 64},
                       {"workflow_run": dict(self.artifacts[-1]["workflow_run"], head_repository_id=3)}):
            with self.subTest(change=change), patch.dict(self.artifacts[-1], change), self.assertRaises(ValueError):
                self.restore()

    def test_checkpoint_payload_hash_and_latest_attempt_are_required(self):
        self.add_stage("sign", 2, change={"files": {"output": "wrong"}})
        with self.assertRaisesRegex(ValueError, "altered sign"):
            self.restore()
        for state in ("skipped", "failure", "cancelled", None):
            self.jobs[2][-1]["conclusion"] = state
            with self.subTest(state=state), self.assertRaisesRegex(ValueError, "Failed or stale job"):
                self.restore()

    def test_test_evidence_attempt_changed_after_validation(self):
        with (patch.object(pipeline, "api", return_value=dict(self.run, status="completed", conclusion="success",
              event="push", path=".github/workflows/ci.yml")), patch.object(pipeline, "git", return_value=self.ctx["source"]),
              self.assertRaisesRegex(ValueError, "attempt changed")):
            pipeline.require_current([["ci", 17, 1, self.ctx["source"], "push"]])

    def test_recheck_pr_merge_against_actual_run_head(self):
        base, head, tested = ("c" * 40, "d" * 40, "e" * 40)
        run = dict(self.run, status="completed", conclusion="success", head_sha=head,
                   event="pull_request", path=".github/workflows/web.yml")
        merge = dict(sha=tested, tree={"sha": self.ctx["tree"]}, parents=[{"sha": base}, {"sha": head}])
        rows = [["web", 17, 2, tested, "pull_request"]]
        with (patch.object(pipeline, "api", side_effect={"actions/runs/17": run,
              f"git/commits/{tested}": merge}.__getitem__),
              patch.object(pipeline, "git", side_effect=lambda _, ref: {"HEAD^1": base, "HEAD^{tree}": self.ctx["tree"]}[ref])):
            pipeline.require_current(rows)
            for change in (dict(sha=head), dict(tree={"sha": head}), dict(parents=[{"sha": head}]),
                           dict(parents=[{"sha": base}, {"sha": tested}]),
                           dict(parents=[{"sha": tested}, {"sha": head}])):
                with self.subTest(change=change), patch.dict(merge, change), self.assertRaisesRegex(ValueError, "PR merge"):
                    pipeline.require_current(rows)

    def test_untrusted_transitive_artifact_is_rejected_before_signing(self):
        with patch.dict(self.artifacts[0]["workflow_run"], head_sha="c"*40), self.assertRaisesRegex(ValueError, "Untrusted"):
            self.restore()


class Publication(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path = Path(self.folder.name)
        self.ctx = dict(source="a" * 40, channel="stable")
        self.assets = {"first": "sha256:" + "a" * 64, "next": "sha256:" + "b" * 64}
        self.first, self.next = [dict(name=k, digest=v, size=1, state="uploaded") for k, v in self.assets.items()]
        self.draft = dict(id=777, name=f"Wut Browser {pipeline.TAG}", tag_name=pipeline.TAG, draft=True,
                          assets=[self.first], target_commitish=self.ctx["source"], body="run marker")
        self.complete = dict(self.draft, assets=[self.first, self.next])
        self.live = dict(self.complete, draft=False, prerelease=False, html_url="test")
        (self.path / "RELEASE_NOTES.md").write_text("run marker\n")

    def resume(self, matches):
        ref = f"{self.ctx['source']}\trefs/tags/{pipeline.TAG}"
        with (patch.object(pipeline, "DIST", self.path), patch.object(pipeline, "OUTPUT", self.path),
              patch.object(pipeline, "context", return_value=self.ctx), patch.object(pipeline, "git", return_value=ref),
              patch.object(pipeline, "verified_assets", return_value=self.assets),
              patch("release_pipeline.time.sleep"),
              patch.object(pipeline, "drafts_and_releases", side_effect=matches),
              patch.object(pipeline, "require_current"), patch.object(pipeline, "api", return_value=self.live),
              patch.object(pipeline, "read", side_effect=[self.assets, {"tested": []}]),
              patch("release_pipeline.subprocess.run") as run):
            pipeline.publish()
            return [call.args[0] for call in run.call_args_list]

    def test_web_archive_must_be_stable_and_match_version_and_build(self):
        def archive(version=pipeline.VERSION, channel="stable", build="match"):
            worker = dict(base="/", build=build, channels=dict(releaseChannel=channel, version=version))
            data = io.BytesIO()
            with ZipFile(data, "w") as z:
                z.writestr("sw.js", "const SHELL = " + json.dumps(worker) + ";\n")
                z.writestr("shell-manifest.json", json.dumps(dict(base="/", build="match")))
                for path in ("index.html", "network/network.json", "network/direct-worker.js"):
                    z.writestr(path, path)
            return data
        pages = pipeline.web_files(archive())
        self.assertEqual(pages["/"], "sha256:" + hashlib.sha256(b"index.html").hexdigest())
        for args in (dict(version="0.0.1"), dict(channel="preview"), dict(build="other")):
            with self.subTest(args=args), self.assertRaisesRegex(ValueError, "Web build"):
                pipeline.web_files(archive(**args))

    def test_live_web_waits_for_all_routes_and_rejects_stale_or_failed_responses(self):
        def response(body, code=0):
            return pipeline.subprocess.CompletedProcess([], code, stdout=body)
        expected = {"/": "sha256:" + hashlib.sha256(b"new").hexdigest(),
                    "/sw.js": "sha256:" + hashlib.sha256(b"worker").hexdigest()}
        with (patch("release_pipeline.subprocess.run") as fetch, patch("release_pipeline.time.sleep") as wait):
            fetch.side_effect = [response(b"new"), response(b"old"), response(b"new"), response(b"worker")]
            pipeline.verify_live_web(expected)
            self.assertEqual(fetch.call_count, 4)
            wait.assert_called_once()
            for bad in (response(b"worker", 22), response(b"old")):
                fetch.side_effect = [response(b"new"), bad]
                with self.assertRaisesRegex(ValueError, "sw.js"):
                    pipeline.verify_live_web(expected, timeout=0)

    def test_release_cannot_finish_without_confirmed_web_and_latest(self):
        pages = {"/sw.js": "worker", "/wut-update.json": "receipt"}
        with (patch.object(pipeline, "OUTPUT", self.path),
              patch.object(pipeline, "post", return_value={}) as post,
              patch.object(pipeline, "promote_web") as promote,
              patch.object(pipeline, "verify_live_web") as live,
              patch.object(pipeline, "read", return_value={"id": 777}),
              patch.object(pipeline, "api", return_value={"id": 778}) as api):
            with self.assertRaisesRegex(ValueError, "Missing Stable Web"):
                pipeline.finish_stable()
            promote.assert_not_called()
            post.return_value = pages
            with self.assertRaisesRegex(ValueError, "Latest changed"):
                pipeline.finish_stable()
            self.assertFalse((self.path / "web-live.json").exists())
            api.return_value = {"id": 777}
            pipeline.finish_stable()
            live.assert_called_with(pages)
            self.assertEqual(json.loads((self.path / "web-live.json").read_text())["files"], pages)

    def test_stable_pin_is_written_only_inside_the_pages_project(self):
        digest = "sha256:" + "e" * 64
        ctx = dict(self.ctx, tree="b" * 40)
        uploads = [{pipeline.WEB_ARCHIVE: {"digest": digest}}, {pipeline.WEB_ARCHIVE: digest}, {"id": 777}]
        with (patch.dict(pipeline.os.environ, {"GITHUB_JOB": "post"}),
              patch.object(pipeline, "OUTPUT", self.path),
              patch.object(pipeline, "context", return_value=ctx),
              patch.object(pipeline, "read", side_effect=uploads),
              patch.object(pipeline, "api", side_effect=[{"id": 777}, {"sha": ctx["source"]}]),
              patch("release_pipeline.subprocess.check_output", side_effect=[b'{"sha":"tree"}', b'{"sha":"commit"}']) as create,
              patch("release_pipeline.subprocess.run") as update):
            pipeline.promote_web()
            tree = json.loads(create.call_args_list[0].kwargs["input"])
            self.assertEqual(len(tree["tree"]), 1)
            pin = tree["tree"][0]
            self.assertEqual(pin["path"], "web/production-web.json")
            self.assertEqual(json.loads(pin["content"]), dict(release=pipeline.TAG, archive=pipeline.WEB_ARCHIVE, digest=digest))
            self.assertIn("force=false", update.call_args.args[0])
            with patch.dict(ctx, channel="preview"), self.assertRaises(ValueError):
                pipeline.promote_web()
            self.assertEqual(update.call_count, 1)

    def test_interrupted_upload_only_appends_missing_files(self):
        calls = self.resume([[self.draft], [self.complete]])
        uploads = [args for args in calls if args[:3] == ["gh", "release", "upload"]]
        self.assertEqual(len(uploads), 1)
        self.assertEqual(uploads[0][-1], str(self.path / "next"))
        self.assertNotIn(str(self.path / "first"), uploads[0])
        self.assertNotIn("--clobber", uploads[0])
        self.assertEqual(calls[-1][:4], ["gh", "api", "--method", "PATCH"])

    def test_ack_lost_after_publish_performs_no_mutation(self):
        self.assertEqual(self.resume([[self.live]]), [])

    def test_wrong_draft_or_incomplete_inventory_is_never_published(self):
        for change in (dict(body="other run"), dict(target_commitish="main"), dict(assets=[self.first, self.first]),
                       dict(assets=[dict(self.first, state="starter")]), dict(assets=[dict(self.first, digest="bad")]),
                       dict(assets=[dict(self.first, name="debug.apk")])):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.resume([[dict(self.draft, **change)]])
        with self.assertRaises(ValueError):
            self.resume([[self.draft]] * 13)

    def test_eventual_consistency_does_not_repeat_a_mutation(self):
        calls = self.resume([[], [], [], [self.draft], [], [self.draft], [self.complete]])
        for verb in ("create", "upload"):
            self.assertEqual(sum(c[:3] == ["gh", "release", verb] for c in calls), 1)
        self.assertEqual(sum("PATCH" in c for c in calls), 1)
        with self.assertRaisesRegex(ValueError, "Draft changed"):
            self.resume([[self.draft], [dict(self.complete, id=888)]])
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            self.resume([[], [self.draft, self.draft]])

    def test_incomplete_or_stale_checksum_list_is_rejected(self):
        sums = self.path / "SHA256SUMS"
        expected = dict(self.assets, SHA256SUMS="sha256:" + "c" * 64)
        rows = [f"{v[7:]}  ./{k}" for k, v in self.assets.items()]
        with (patch.object(pipeline, "DIST", self.path), patch.object(pipeline, "inventory", return_value=expected),
              patch.object(pipeline, "web_files")):
            sums.write_text("\n".join(rows))
            self.assertEqual(pipeline.verified_assets(), expected)
            for bad in (rows[:1], rows * 2, [rows[0], rows[1] + ".old"]):
                sums.write_text("\n".join(bad))
                with self.assertRaises(ValueError):
                    pipeline.verified_assets()

    def post(self, payload, *, latest=777):
        name = "wut-test.apk"
        expected = "sha256:" + hashlib.sha256(b"test-only bytes").hexdigest()
        url = f"https://github.com/{pipeline.REPO}/releases/download/{pipeline.TAG}/{name}"
        live = dict(self.live, assets=[dict(name=name, digest=expected, browser_download_url=url,
                                            state="uploaded", size=len(b"test-only bytes"))])
        ref = f"{self.ctx['source']}\trefs/tags/{pipeline.TAG}"
        (self.path / "publish").mkdir(exist_ok=True)
        (self.path / "publish/RELEASE_NOTES.md").write_text("run marker\n")

        def download(args, **kwargs):
            self.assertEqual(args[0], "curl")
            self.assertEqual(args[-1], url)
            Path(args[-2]).write_bytes(payload)

        with (patch.object(pipeline, "INPUT", self.path), patch.object(pipeline, "OUTPUT", self.path),
              patch.object(pipeline, "context", return_value=self.ctx), patch.object(pipeline, "git", return_value=ref),
              patch.object(pipeline, "api", side_effect=[live] + [{"id": latest}] * 6),
              patch.object(pipeline, "read", side_effect=[{"id": 777}, {name: expected}]),
              patch("release_pipeline.time.sleep"), patch("release_pipeline.subprocess.run", side_effect=download)):
            pipeline.post()

    def test_post_release_download_compares_bytes_and_latest(self):
        with self.assertRaisesRegex(ValueError, "Latest"):
            self.post(b"test-only bytes", latest=778)
        with self.assertRaisesRegex(ValueError, "Public download mismatch"):
            self.post(b"test-only byteX")
        self.post(b"test-only bytes")
        self.assertEqual(set(pipeline.read(self.path / "downloads.json")), {"wut-test.apk"})


class SignedUpgrade(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name)
        android = pipeline.import_module("verify-release-version")
        apk = self.folder / pipeline.APK
        apk.write_bytes(b"offline negative control")
        common = dict(signerSha256=android.PRODUCTION_SIGNER, applicationId=android.PACKAGE)
        old = dict(common, sha256=pipeline.BASELINE_SHA256, versionCode=pipeline.BASELINE_CODE,
                   versionName=pipeline.BASELINE_VERSION)
        new = dict(common, sha256=pipeline.digest(apk), versionCode=pipeline.CODE, versionName=pipeline.VERSION)
        self.continuity = dict(status="verified", candidate=new, baseline=old)
        self.proof = dict(physicalDevice=False, seedSettleSeconds=35, backgroundSettleSeconds=5,
                          baselineApkSha256=old["sha256"], candidateApkSha256=new["sha256"],
                          status="passed", selectedFixtureTabRestored=True, uninstallOrDataClearBetweenVersions=False,
                          baselineBlankBeforeSelection=True, blankBeforeSelection=True,
                          noDefaultNetworkBeforeFirstLaunch=True, androidApi=35,
                          beforeVersionCode=pipeline.BASELINE_CODE, afterVersionCode=pipeline.CODE,
                          uiCapture=dict(targetInstrumentation=False, targetDebugging=False, appPrivateDataRead=False),
                          marker="signed-upgrade-" + "1" * 32)
        (self.folder / "install-r.txt").write_text("Success\n")
        for key in ("seedWriteStorage", "seedStorage", "baselineRestartStorage", "upgradedStorage"):
            self.proof[key] = dict.fromkeys(("local", "cookie", "indexed", "cache"), self.proof["marker"])

    def check_proof(self):
        pipeline.write(self.folder / "version-and-signer-continuity.json", self.continuity)
        pipeline.write(self.folder / "result.json", self.proof)
        pipeline.verify_upgrade(self.folder, self.folder)

    def test_wrong_apk_signer_or_rollback_is_rejected(self):
        for change in (dict(signerSha256="changed"), dict(sha256="wrong"), dict(versionCode=pipeline.BASELINE_CODE)):
            with patch.dict(self.continuity["candidate"], change), self.assertRaisesRegex(ValueError, "certificate"):
                self.check_proof()

    def test_no_reseed_no_missing_stores_no_missing_raw_capture(self):
        for flag in ("baselineBlankBeforeSelection", "blankBeforeSelection"):
            with patch.dict(self.proof, {flag: False}), self.assertRaises(ValueError):
                self.check_proof()
        with patch.dict(self.proof, uninstallOrDataClearBetweenVersions=True), self.assertRaises(ValueError):
            self.check_proof()
        for key in ("seedWriteStorage", "seedStorage", "baselineRestartStorage", "upgradedStorage"):
            with patch.dict(self.proof[key], cache=None), self.assertRaisesRegex(ValueError, key):
                self.check_proof()
        with self.assertRaises(FileNotFoundError):
            self.check_proof()


if __name__ == "__main__":
    unittest.main()
