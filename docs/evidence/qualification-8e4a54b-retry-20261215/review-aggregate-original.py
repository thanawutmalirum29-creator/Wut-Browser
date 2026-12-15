"""Bind the new aggregate original to independently verified producer evidence."""
from pathlib import Path
import hashlib
import json
import os
import sys
import zipfile

BASE = Path(__file__).resolve().parent
REPO = Path('/workspace/scratch/a3dade00c754/Wut-Browser-qualification-8e4')
NATIVE = Path('/workspace/scratch/a3dade00c754/android-native-49426996803')
os.chdir(REPO)
sys.path.insert(0, str(REPO / 'scripts'))
from impact import identity
from android_versions import GROUPS, UPGRADES

def read(name):
    return json.loads((BASE / name).read_text())

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

run, jobs, listing = (read(f'attempt2-terminal-{kind}.json') for kind in ('run', 'jobs', 'artifacts'))
producer = read('attempt2-terminal-producer-review.json')
assert producer['latestRunStatus'] == 'completed' and producer['latestRunConclusion'] == 'success'
assert producer['latestAttempt'] == 2
job = next(j for j in jobs['jobs'] if j['name'] == 'verify-complete-evidence')
assert job['id'] == 152158271627 and job['run_attempt'] == 2
assert job['status'] == 'completed' and job['conclusion'] == 'success'
assert job['started_at'] >= run['run_started_at']
assert any(s['name'] == 'Recheck raw JUnit, upgrade, migration, source bindings and WebRTC counters'
           and s['conclusion'] == 'success' for s in job['steps'])
item = next(a for a in listing['artifacts'] if a['name'] == 'ci-verification-2')
archive = BASE / f"original-{item['id']}.zip"
assert archive.stat().st_size == item['size_in_bytes']
assert 'sha256:' + sha(archive) == item['digest']
with zipfile.ZipFile(archive) as z:
    assert z.namelist() == ['verified.json']
    raw = z.read('verified.json')
    assert raw == (BASE / 'attempt2-verified-original.json').read_bytes()
result = json.loads(raw)
assert (result['source'], result['tree'], result['runId'], result['attempt']) == (
    'a1db52f94668656eac8ab89f61745c38ac028282', 'd6bcaded77a253b497ef6c8922e10b3913d3cb4d', 49426996803, 2)
assert result['channel'] == 'smoke' and result['reused'] == {}
originals = {a['name']: {'id': a['artifact'], 'digest': a['digest']} for a in producer['artifacts']}
groups = {
    'android': ['android-inputs-1', 'build-reports-and-debug-apk-1', 'android-device-test-evidence-1',
                'android-api35-regression-evidence-1', *(f'shadow-{lane}-1' for lane in (*GROUPS, *UPGRADES))],
    'cloud': [f'cloud-streams-{n}-0-1' for n in (1, 2, 4, 6, 8)],
    'host': ['cloud-host-1'],
}
expected_artifacts = {name: originals[name] for names in groups.values() for name in names}
assert result['artifacts'] == expected_artifacts and len(expected_artifacts) == 18
source = read('source-1/source.json')
assert source['attempt'] == 1 and source['commit'] == result['source'] and source['tree'] == result['tree']
assert source['reused'] == {}
expected_proofs = {group: identity(source['suites'][group], {name: originals[name] for name in names})
                   for group, names in groups.items()}
assert result['proofs'] == expected_proofs
canonical = read('canonical-independent-review.json')
api35 = read('api35-independent-review.json')
assert result['fullSuite'] == canonical['unchangedNativeGate']['fullSuite']
assert result['api35Regression'] == api35['result']['summary']
assert result['shadowComparison'] == canonical['unchangedShadowComparison']
assert result['cloudHost'] == read('host-independent-review.json')['checks']
cloud = []
for n in (1, 2, 4, 6, 8):
    verified = read(f'smoke-{n}-independent-review.json')
    assert verified['validatorPassed'] is True and verified['allInputHashesMatch'] is True
    cloud.append(verified['result'] | {'reportSha256': verified['reportSha256']})
assert result['cloudPlay'] == cloud
durations = {}
for lane in (*GROUPS, *UPGRADES, 'canonical', 'api35-regression'):
    path = NATIVE / ('api35/extracted/regression.json' if lane == 'api35-regression'
                     else f'{lane}/extracted/evidence/device-run.json')
    device = json.loads(path.read_text())
    durations[lane] = (device['finishedEpochMs'] - device['startedEpochMs']) / 1000
assert result['deviceSeconds'] == durations
negative = ['unmarked-stable', 'pr-as-stable', 'branch-as-main', 'stale-device-source', 'canonical-as-shadow',
            'missing-artifact', 'incomplete-canonical-sequence', 'shadow-as-canonical', 'wrong-migration-baseline',
            'duplicate-case', 'required-failure', 'required-skipped', 'missing-case', 'wrong-hash',
            'stalled-frames', 'duplicate-tap', 'reversed-input', 'missing-duration']
assert result['negativeControls'] == negative
assert 'a1db52f94668656eac8ab89f61745c38ac028282' in (BASE / 'aggregate-job-152158271627.log').read_text()
out = {'reviewer': 'Agent 3 / qa_security', 'run': 49426996803, 'attempt': 2,
       'head': run['head_sha'], 'source': result['source'], 'tree': result['tree'],
       'runStatus': 'completed', 'runConclusion': 'success', 'job': job, 'artifact': item,
       'verifiedJsonSha256': hashlib.sha256(raw).hexdigest(),
       'originalJobLogSha256': sha(BASE / 'aggregate-job-152158271627.log'),
       'originalJobLogLosslessGzipSha256': sha(BASE / 'aggregate-job-152158271627.log.gz'),
       'unchangedCollectorVerifiedTwentyCarriedExecutions': True,
       'currentAttemptExecutions': ['cloud-play', 'verify-complete-evidence'],
       'aggregateOriginalInputs': result['artifacts'], 'allEighteenInputsRetainProducerAttemptOne': True,
       'exactIndependentResultsMatch': ['canonical68', 'api35Selected42', 'all8Shadows', 'cloudSmoke1/2/4/6/8', 'cloudHost28', 'deviceDurations'],
       'unitEvidence': {'tests': 119, 'app': 53, 'core': 66, 'independentReceiptSha256': sha(BASE / 'build-units-independent-review.json')},
       'proofIdentitiesRecomputedWithUnchangedIdentity': expected_proofs,
       'negativeControlsReportedBySuccessfulOriginalCI': negative,
       'negativeControlsExecutedAgainLocally': False,
       'sourceReceiptProducerAttempt': 1, 'channel': 'smoke', 'crossRunReuse': {},
       'releaseQualified': False,
       'scope': 'Short CI and exact selective-retry provenance verified. Attempt1 remains an original149/150 failure. Final frozen-source preview/stable endurance and release gates remain separate.'}
(BASE / 'aggregate-attempt2-independent-review.json').write_text(json.dumps(out, indent=2) + '\n')
print(json.dumps({'run': out['run'], 'attempt': 2, 'status': 'success', 'carriedExecutions': 20,
                  'aggregateInputArtifacts': 18, 'negativeControlsReported': 18,
                  'allIndependentComponentResultsMatch': True, 'releaseQualified': False}))
