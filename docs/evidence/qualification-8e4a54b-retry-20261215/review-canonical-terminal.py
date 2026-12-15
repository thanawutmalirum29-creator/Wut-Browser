"""Independent unchanged native gate and terminal attempt-1 retry guard."""
from pathlib import Path
import hashlib
import json
import os
import sys
import zipfile

BASE = Path(__file__).resolve().parent
ROOT = Path('/workspace/scratch/a3dade00c754/android-native-49426996803')
REPO = Path('/workspace/scratch/a3dade00c754/Wut-Browser-qualification-8e4')
SOURCE = 'a1db52f94668656eac8ab89f61745c38ac028282'
TREE = 'd6bcaded77a253b497ef6c8922e10b3913d3cb4d'
HEAD = '8e4a54b947ee63d32b8259fc19135c77eb197c6e'
RUN = 49426996803
os.chdir(REPO)
sys.path.insert(0, str(REPO / 'scripts'))
from android_shards import gate, compare, verify_inputs
from android_versions import GROUPS, UPGRADES
from merge_evidence import Evidence, git

def read(name):
    return json.loads((BASE / name).read_text())

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

assert git('rev-parse', 'HEAD', 'HEAD^{tree}').splitlines() == [SOURCE, TREE]
run = read('attempt1-terminal-run.json')
attempt = read('attempt1-terminal-attempt.json')
jobs = read('attempt1-terminal-jobs.json')
artifacts = read('attempt1-terminal-artifacts.json')
pr = read('attempt1-terminal-pr.json')
assert run['id'] == attempt['id'] == RUN
assert run['run_attempt'] == attempt['run_attempt'] == 1
assert run['status'] == attempt['status'] == 'completed'
assert run['conclusion'] == attempt['conclusion'] == 'failure'
for key in ('id', 'head_sha', 'head_branch', 'event', 'path'):
    assert run[key] == attempt[key]
assert run['head_sha'] == HEAD and run['event'] == 'pull_request'
assert run['path'] == '.github/workflows/ci.yml'
assert run['repository']['id'] == run['head_repository']['id'] == 1493799673
assert pr['head']['sha'] == HEAD and pr['merge_commit_sha'] == SOURCE
assert git('show', '-s', '--format=%P', SOURCE).split() == [pr['base']['sha'], HEAD]
assert len(jobs['jobs']) == jobs['total_count'] == 24
assert all(j['status'] == 'completed' and j['run_attempt'] == 1 and j['run_id'] == RUN
           and j['head_sha'] == HEAD for j in jobs['jobs'])
assert [(j['id'], j['name']) for j in jobs['jobs'] if j['conclusion'] == 'failure'] == [(152142134708, 'cloud-play')]
assert not any(j['conclusion'] == 'cancelled' for j in jobs['jobs'])
assert len(artifacts['artifacts']) == artifacts['total_count'] == 24

ev = Evidence.__new__(Evidence)
ev.run, ev.attempt, ev.latest_attempt = run, 1, 1
ev.jobs, ev.artifacts = jobs['jobs'], artifacts['artifacts']
ev.downloaded, ev._prior = {}, None
ev.require_jobs(['build', 'device-tests', 'device-tests-api35-regression',
                 *('device-api37-' + lane for lane in (*GROUPS, *UPGRADES))], check_image=True)
item = ev.artifact('android-device-test-evidence')
archive = ROOT / 'canonical' / f"original-{item['id']}.zip"
assert archive.stat().st_size == item['size_in_bytes']
assert 'sha256:' + sha(archive) == item['digest']
members = 0
with zipfile.ZipFile(archive) as z:
    assert len(z.namelist()) == len(set(z.namelist()))
    for entry in z.infolist():
        path = Path(entry.filename)
        assert not path.anchor and '..' not in path.parts and path.parts
        assert '\\' not in entry.filename and ':' not in entry.filename
        if entry.is_dir():
            continue
        local = ROOT / 'canonical/extracted' / path
        assert local.stat().st_size == entry.file_size
        with z.open(entry) as raw, local.open('rb') as disk:
            assert hashlib.file_digest(raw, 'sha256').digest() == hashlib.file_digest(disk, 'sha256').digest()
        members += 1

bundle = read('android-build-bundle-independent-review.json')['bundle']
canonical = ROOT / 'canonical/extracted/evidence'
roots = {lane: ROOT / lane / 'extracted/evidence' for lane in (*GROUPS, *UPGRADES)}
verify_inputs(canonical, 'canonical', bundle)
native = gate.validate_evidence(canonical, SOURCE, REPO)
comparison = compare(SOURCE, roots, canonical, bundle)
assert comparison['cases'] == 68 and comparison['passed'] == 60
assert comparison['equivalentInventory'] is True and comparison['releaseEvidence'] is False
report = {'reviewer': 'Agent 3 / qa_security', 'head': HEAD, 'source': SOURCE, 'tree': TREE,
          'run': RUN, 'attempt': 1, 'artifact': item, 'originalMembersVerified': members,
          'actualBuildArtifact': bundle['artifactId'], 'unchangedNativeGate': native,
          'unchangedShadowComparison': comparison,
          'validatorSourceHashes': {name: sha(REPO / 'scripts' / name) for name in
                                   ('android_shards.py', 'verify-release-evidence.py', 'parse-instrumentation.py')},
          'scope': 'Actual original canonical and all eight shadows; no local device execution or overall CI pass claim.'}
(BASE / 'canonical-independent-review.json').write_text(json.dumps(report, indent=2) + '\n')

files = {}
for path in [*BASE.glob('original-*.zip'), *ROOT.glob('*/original-*.zip')]:
    files.setdefault(int(path.stem.split('-')[1]), []).append(path)
retained = []
for row in artifacts['artifacts']:
    candidates = files.get(row['id'], [])
    assert len(candidates) == 1
    path = candidates[0]
    assert path.stat().st_size == row['size_in_bytes']
    digest = sha(path)
    assert 'sha256:' + digest == row['digest']
    assert row['workflow_run']['id'] == RUN and row['workflow_run']['head_sha'] == HEAD
    assert not row['expired']
    retained.append({'artifact': row['id'], 'name': row['name'], 'bytes': row['size_in_bytes'],
                     'sha256': digest, 'local': str(path)})
guard = {'reviewer': 'Agent 3 / qa_security', 'run': RUN, 'attempt': 1, 'head': HEAD,
         'source': SOURCE, 'tree': TREE, 'runTerminal': True, 'allJobsTerminal': True,
         'jobCount': 24, 'onlyFailedJob': 152142134708, 'canonicalSucceeded': True,
         'nativeOriginalsIndependentlyValidated': True, 'artifactCount': 24,
         'allOriginalArchivesRetainedAndDigestVerified': True, 'retained': retained,
         'originalCloudFailureRetained': read('cloud-play-failure-independent-review.json')['originalLog'],
         'sourceAndPRUnchangedAtGuard': True, 'retryInvokedByQA': False,
         'decision': 'Ready for Root to re-read current head/attempt and invoke the single unchanged selective cloud-play retry.',
         'qualification': False,
         'limits': 'Attempt 1 remains failed149/150. Root alone owns one retry. This guard does not relabel producer artifacts or bypass the dependent aggregate.'}
(BASE / 'attempt1-terminal-retry-guard.json').write_text(json.dumps(guard, indent=2) + '\n')
print(json.dumps({'canonical': 'passed', 'cases': 68, 'passed': 60, 'explicitSkips': 8,
                  'allEightShadowsEquivalent': True, 'canonicalOriginalMembers': members,
                  'allJobsTerminal': True, 'retainedOriginals': 24, 'onlyFailure': 152142134708,
                  'retryInvokedByQA': False}))
