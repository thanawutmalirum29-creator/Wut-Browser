"""Resolve actual selective-retry producers with the unchanged frozen collector."""
from pathlib import Path
import hashlib
import json
import os
import sys

BASE = Path(__file__).resolve().parent
REPO = Path('/workspace/scratch/a3dade00c754/Wut-Browser-qualification-8e4')
os.chdir(REPO)
sys.path.insert(0, str(REPO / 'scripts'))
import merge_evidence as gate
from android_versions import GROUPS, UPGRADES

def read(name):
    return json.loads((BASE / name).read_text())

prefix = sys.argv[1] if len(sys.argv) > 1 else 'observed'
run = read(f'attempt2-{prefix}-run.json')
jobs = read(f'attempt2-{prefix}-jobs.json')
artifacts = read(f'attempt2-{prefix}-artifacts.json')
prior_run = read('attempt1-terminal-attempt.json')
prior_jobs = read('attempt1-terminal-jobs.json')
assert run['id'] == 49426996803 and run['run_attempt'] == 2
assert run['head_sha'] == '8e4a54b947ee63d32b8259fc19135c77eb197c6e'
assert run['repository']['id'] == run['head_repository']['id'] == 1493799673
assert gate.git('rev-parse', 'HEAD', 'HEAD^{tree}').splitlines() == [
    'a1db52f94668656eac8ab89f61745c38ac028282', 'd6bcaded77a253b497ef6c8922e10b3913d3cb4d']
cache = {
    'actions/runs/49426996803/attempts/2/jobs?per_page=100': jobs,
    'actions/runs/49426996803/attempts/1/jobs?per_page=100': prior_jobs,
    'actions/runs/49426996803/artifacts?per_page=100': artifacts,
    'actions/runs/49426996803/attempts/1': prior_run,
}

def cached_api(path):
    if path not in cache:
        raise ValueError('Unretained primary API request: ' + path)
    return cache[path]

gate.api = cached_api
actual = gate.Evidence(run)
mapping = []
for latest in jobs['jobs']:
    if latest['conclusion'] != 'success':
        continue
    owner = actual.for_job(latest['name'])
    original = next(row for row in owner.jobs if row['name'] == latest['name'])
    expected = 2 if latest['name'] in ('cloud-play', 'verify-complete-evidence') else 1
    assert owner.attempt == expected
    mapping.append({'name': latest['name'], 'latestDisplayedJob': latest['id'],
                    'actualProducerJob': original['id'], 'actualProducerAttempt': owner.attempt,
                    'startedAt': original['started_at'], 'completedAt': original['completed_at'],
                    'carriedExecutionUnchanged': owner.attempt == 1})

names = {'source': 'evidence', 'source-linux': 'desktop-linux', 'source-windows': 'desktop-windows',
         'desktop-linux': 'desktop-linux', 'desktop-windows': 'desktop-windows',
         'cloud-host': 'cloud-host', 'cloud-image': 'cloud-host',
         'android-inputs': 'build', 'build-reports-and-debug-apk': 'build',
         'android-device-test-evidence': 'device-tests',
         'android-api35-regression-evidence': 'device-tests-api35-regression'}
names.update({f'cloud-streams-{n}-0': f'cloud-smoke-{n}' for n in (1, 2, 4, 6, 8)})
names.update({f'shadow-{lane}': f'device-api37-{lane}' for lane in (*GROUPS, *UPGRADES)})
retained = {row['artifact']: row for row in read('attempt1-terminal-retry-guard.json')['retained']}
resolved = []
for name, job in names.items():
    owner = actual.for_job(job)
    item = owner.artifact(name)
    assert owner.attempt == 1 and item['id'] in retained
    assert item['size_in_bytes'] == retained[item['id']]['bytes']
    assert item['digest'] == 'sha256:' + retained[item['id']]['sha256']
    resolved.append({'name': item['name'], 'artifact': item['id'], 'digest': item['digest'],
                     'actualProducerAttempt': 1, 'actualProducerJob': next(j['id'] for j in owner.jobs if j['name'] == job)})
assert len(resolved) == len(retained) == 24
assert len([row for row in mapping if row['actualProducerAttempt'] == 1]) == 20
if prefix == 'terminal':
    gate.verify_run(run, 'ci', run['head_sha'], 'pull_request')
    assert len(mapping) == 22
    actual.for_job('verify-complete-evidence').require_jobs(['verify-complete-evidence'], check_image=True)
result = {'reviewer': 'Agent 3 / qa_security', 'run': run['id'], 'latestAttempt': 2,
          'latestRunStatus': run['status'], 'latestRunConclusion': run['conclusion'],
          'head': run['head_sha'], 'source': 'a1db52f94668656eac8ab89f61745c38ac028282',
          'tree': 'd6bcaded77a253b497ef6c8922e10b3913d3cb4d',
          'unchangedCollectorSha256': hashlib.sha256((REPO / 'scripts/merge_evidence.py').read_bytes()).hexdigest(),
          'apiTransportOnlyReplaced': True, 'producerMappings': mapping, 'artifacts': resolved,
          'qualification': False, 'scope': 'Actual producer resolution and artifact identities. Original first-attempt failure remains retained; final release endurance is separate.'}
(BASE / f'attempt2-{prefix}-producer-review.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'carriedExecutionsVerified': 20, 'originalProducerArtifacts': 24,
                  'currentExecutions': [row['name'] for row in mapping if row['actualProducerAttempt'] == 2],
                  'runStatus': run['status'], 'runConclusion': run['conclusion']}))
