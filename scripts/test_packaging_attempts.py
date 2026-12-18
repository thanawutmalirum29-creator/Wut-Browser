"""Offline checks for one-platform retries on an otherwise successful main build."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from merge_evidence import Evidence, REPO, digest, git
from desktop_evidence import stage_release
from cloud_evidence import stage_image


class PackagingAttempts(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.output = Path(self.tmp.name)
        self.run = dict(id=65, run_attempt=2, event='push', head_branch='main', head_sha='main-sha',
                        status='completed', conclusion='success', repository={'id': 12, 'full_name': REPO})
        def job(name, attempt, result='success'):
            return dict(name=name, run_id=65, run_attempt=attempt, head_sha='main-sha', conclusion=result,
                        steps=[dict(name=n, conclusion='success') for n in
                               ['Build and restart the container host', 'Export the tested Docker image']])
        self.jobs = {1: [job('desktop-windows', 1, 'failure'), job('desktop-linux', 1), job('cloud-host', 1)],
                     2: [job('desktop-windows', 2)]}
        def query(url):
            if '/attempts/' in url:
                rows = self.jobs[int(url.split('/attempts/')[1].split('/')[0])]
                return {'jobs': rows, 'total_count': len(rows)}
            return {'artifacts': [], 'total_count': 0}
        api = patch('merge_evidence.api', side_effect=query)
        api.start()
        self.addCleanup(api.stop)
        self.evidence = Evidence(self.run)

    def copied_plan(self, change=None, prior_change=None, conflict=False):
        start = "2026-12-14T06:42:38Z"
        run = dict(self.run, path=".github/workflows/ci.yml", run_started_at=start,
                   head_repository=self.run["repository"])
        prior = dict(run, run_attempt=1, run_started_at="2026-12-14T06:15:21Z")
        prior.update(prior_change or {})
        job = dict(self.jobs[1][1], name="evidence", id=100, runner_id=8, runner_name="linux",
                   started_at="2026-12-14T06:15:25Z", completed_at="2026-12-14T06:15:35Z")
        copy = dict(job, id=200, run_attempt=2)
        copy.update(change or {})
        retry = dict(self.jobs[2][0], name="device-tests-api35-regression", completed_at="2026-12-14T06:56:16Z")
        record = dict(id=91, name="source-1", expired=False, digest="sha256:" + "1"*64,
                      workflow_run=dict(id=65, repository_id=12, head_repository_id=12, head_sha="main-sha"))
        files = [record, dict(record, id=92, name="android-api35-regression-evidence-2")]
        if conflict:
            files.append(dict(record, id=93, name="source-2", expired=True))
        listing = {"total_count": len(files), "artifacts": files}
        calls = [dict(total_count=2, jobs=[copy, retry]), listing, prior, dict(total_count=1, jobs=[job]), listing]
        with patch("merge_evidence.api", side_effect=calls):
            evidence = Evidence(run)
            self.assertEqual(evidence.for_job(retry["name"]).artifact("android-api35-regression-evidence")["id"], 92)
            owner = evidence.for_job("evidence")
            self.assertIs(owner.downloaded, evidence.downloaded)
            return owner.artifact("source")["id"]

    def test_api35_only_retry_uses_original_plan_and_new_device_result(self):
        self.assertEqual(self.copied_plan(), 91)

    def test_reject_changed_execution_different_attempt_or_conflicting_file(self):
        for change in ({"runner_id": 9}, {"steps": []}, {"conclusion": "failure"},
                       {"completed_at": "2026-12-14T06:42:38Z"}, {"started_at": "2026-12-14T06:15:29Z"}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.copied_plan(change)
        for change in ({"head_sha": "changed"}, {"status": "in_progress"}, {"run_attempt": 2}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.copied_plan(prior_change=change)
        with self.assertRaisesRegex(ValueError, "Conflicting newer artifact"):
            self.copied_plan(conflict=True)

    def test_cannot_resolve_a_partial_list_of_jobs(self):
        for page in ({'jobs': []}, {'jobs': self.jobs[2], 'total_count': 2}):
            with patch('merge_evidence.api', return_value=page), self.assertRaisesRegex(ValueError, 'Incomplete'):
                Evidence(self.run)

    def test_cannot_resolve_a_partial_artifact_inventory(self):
        for page in ({"artifacts": []}, {"artifacts": [], "total_count": 1}):
            with patch("merge_evidence.api", side_effect=[dict(jobs=[], total_count=0), page]), \
                    self.assertRaisesRegex(ValueError, "Incomplete artifact"):
                Evidence(self.run)

    def test_retry_artifacts_on_second_page_and_inventory_drift(self):
        jobs = dict(jobs=[], total_count=0)
        first = dict(artifacts=[dict(id=i) for i in range(1, 101)], total_count=101)
        last = dict(artifacts=[dict(id=101)], total_count=101)
        with patch("merge_evidence.api", side_effect=[jobs, first, last]) as fetch:
            self.assertEqual(Evidence(self.run).artifacts[-1]["id"], 101)
            self.assertTrue(fetch.call_args.args[0].endswith("&page=2"))
        for change in (dict(artifacts=[dict(id=1)]), dict(total_count=102)):
            with patch("merge_evidence.api", side_effect=[jobs, first, dict(last, **change)]), self.assertRaises(ValueError):
                Evidence(self.run)

    def test_only_retry_changed_package(self):
        calls = []
        def receipt(owner, directory, platform):
            calls.append((platform, owner.attempt))
            return {'environment': {}, 'mode': 'test', 'attempt': owner.attempt}
        def verify(owner, sha, platform, env, folder, *, full):
            owner.require_jobs(['desktop-' + platform])
            self.assertTrue(full)
            owner.downloaded[f'desktop-{platform}-{owner.attempt}'] = {'id': owner.attempt}
            return {'source': {'environment': {}, 'mode': 'test', 'attempt': owner.attempt},
                    'checks': {'sha256': {}}}
        with patch.object(Evidence, 'receipt', receipt), patch('desktop_evidence.verify_desktop', verify):
            results = stage_release(self.evidence, 'main-sha', self.output)
        self.assertEqual(set(calls), {('linux', 1), ('windows', 2)})
        self.assertEqual([results[p]['artifact']['id'] for p in ('linux', 'windows')], [1, 2])

    def test_reused_desktop_checks_follow_the_platform_job_on_a_retried_pr(self):
        # The merged PR is at attempt 2. Only the first attempt produced Linux.
        pr = Evidence(dict(self.run, event='pull_request'))
        before = git('rev-parse', 'HEAD^1')
        def receipt(owner, directory, platform):
            return dict(environment={}, mode='reuse', tree='tree', before=before, artifacts={},
                        origin=[pr.run['id'], 2, 'tested'])
        def verify(owner, sha, platform, env, folder, *, full=True):
            owner.require_jobs(['desktop-' + platform])
            if sha == 'tested':
                self.assertTrue(full)
                return {'checks': {'producer': owner.attempt}}
            self.assertFalse(full)
            owner.downloaded[f'desktop-{platform}-{owner.attempt}'] = {'id': owner.attempt}
            return {'source': receipt(owner, folder, platform), 'checks': {'sha256': {}}}
        with patch.object(Evidence, 'receipt', receipt), patch('desktop_evidence.verify_desktop', verify), \
                patch('desktop_evidence.verify_pr', return_value=(pr, 'tested')):
            results = stage_release(self.evidence, 'main-sha', self.output)
        self.assertEqual([results[p]['reusedChecks']['producer'] for p in ('linux', 'windows')], [1, 2])

    def test_export_requires_successful_host_job_on_originating_attempt(self):
        def download(owner, name, root):
            self.assertEqual(owner.attempt, 1)
            self.assertEqual(name, 'cloud-image')
            source = git('rev-parse', 'HEAD^{tree}')
            (root/'source.txt').write_text(f'main-sha\n{source}\nv24.24.0\n')
            image = 'sha256:' + 'a'*64
            (root/'image.txt').write_text(image)
            (root/'container.log').write_text('Wut container smoke passed ' + image)
            file = root/'wut-cloud-host-0.5.5.docker.tar.gz'
            file.write_bytes(b'offline staging control')
            (root/'SHA256SUMS').write_text(f'{digest(file)}  {file.name}')
            owner.downloaded['cloud-image-1'] = {'id': 1}
        with patch.object(Evidence, 'download', download):
            data = stage_image(self.evidence, 'main-sha', self.output)
        self.assertEqual(data['artifact']['id'], 1)

    def test_never_fall_back_past_a_newer_job(self):
        for result in ('failure', 'cancelled', 'skipped', 'timed_out', None):
            for name in ('desktop-linux', 'cloud-host'):
                self.jobs[2].append(dict(self.jobs[2][0], name=name, conclusion=result))
                with self.subTest(job=name, result=result), self.assertRaisesRegex(ValueError, 'Failed or stale job'):
                    if name == 'desktop-linux':
                        stage_release(self.evidence, 'main-sha', self.output)
                    else:
                        stage_image(self.evidence, 'main-sha', self.output)
                self.jobs[2].pop()

    def test_run_id_attempt_and_commit_are_not_interchangeable(self):
        for change in ({'head_sha': 'wrong'}, {'run_id': 66}, {'run_attempt': 2}, {'conclusion': 'failure'}):
            for name in ('desktop-linux', 'cloud-host'):
                row = next(j for j in self.jobs[1] if j['name'] == name)
                with self.subTest(name=name, change=change), patch.dict(row, change), self.assertRaisesRegex(ValueError, 'Failed or stale job'):
                    if name == 'desktop-linux':
                        stage_release(self.evidence, 'main-sha', self.output)
                    else:
                        stage_image(self.evidence, 'main-sha', self.output)


if __name__ == '__main__':
    unittest.main()
