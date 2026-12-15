"""Independently bind actual build APKs and API35 originals to frozen 8e4 source."""
from pathlib import Path
import hashlib
import json
import os
import sys
import tempfile
import zipfile

BASE = Path(__file__).resolve().parent
NATIVE = Path('/workspace/scratch/a3dade00c754/android-native-49426996803')
REPO = Path('/workspace/scratch/a3dade00c754/Wut-Browser-qualification-8e4')
SOURCE = 'a1db52f94668656eac8ab89f61745c38ac028282'
TREE = 'd6bcaded77a253b497ef6c8922e10b3913d3cb4d'
HEAD = '8e4a54b947ee63d32b8259fc19135c77eb197c6e'
os.chdir(REPO)
sys.path.insert(0, str(REPO / 'scripts'))
from android_shards import verify_bundle, verify_inputs, reparse, gate
from merge_evidence import git
assert git('rev-parse', 'HEAD', 'HEAD^{tree}').splitlines() == [SOURCE, TREE]
rows = json.loads((BASE / 'native-source-live-artifacts.json').read_text())
assert len(rows['artifacts']) == rows['total_count']
rows = {row['id']: row for row in rows['artifacts']}

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def verify_zip(row, archive):
    assert not row['expired'] and row['workflow_run']['id'] == 49426996803
    assert row['workflow_run']['head_sha'] == HEAD
    assert archive.stat().st_size == row['size_in_bytes']
    assert 'sha256:' + sha(archive) == row['digest']
    with zipfile.ZipFile(archive) as z:
        assert len(z.namelist()) == len(set(z.namelist()))
        for name in z.namelist():
            part = Path(name)
            assert not part.anchor and '..' not in part.parts and part.parts
            assert '\\' not in name and ':' not in name

row = rows[16827602018]
archive = NATIVE / 'build-inputs/original-16827602018.zip'
verify_zip(row, archive)
with tempfile.TemporaryDirectory(prefix='actual-apk-bundle-', dir=NATIVE) as temp:
    folder = Path(temp)
    with zipfile.ZipFile(archive) as z:
        z.extractall(folder)
    bundle = verify_bundle(folder, row, SOURCE, TREE, 49426996803, 1)
    expected = json.loads((NATIVE / 'browser-cloud/extracted/evidence/build-inputs.json').read_text())
    assert bundle == expected
    manifest = (folder / 'manifest.json').read_bytes()
    (NATIVE / 'build-inputs/manifest.json').write_bytes(manifest)
    members = [{'name': p.relative_to(folder).as_posix(), 'bytes': p.stat().st_size, 'sha256': sha(p)}
               for p in sorted(folder.rglob('*')) if p.is_file()]
bundle_review = {'reviewer': 'Agent 3 / qa_security', 'head': HEAD, 'source': SOURCE, 'tree': TREE,
                 'run': 49426996803, 'attempt': 1, 'artifact': row, 'bundle': bundle,
                 'originalMembers': members, 'actualApkAndMetadataHashesVerified': True,
                 'unchangedVerifyBundlePassed': True, 'temporaryExtractionRemoved': True,
                 'executedArtifacts': False, 'scope': 'Actual original build bytes and manifest, not a new build or device execution.'}
(BASE / 'android-build-bundle-independent-review.json').write_text(json.dumps(bundle_review, indent=2) + '\n')

row = rows[16828156378]
archive = NATIVE / 'api35/original-16828156378.zip'
verify_zip(row, archive)
member_count = 0
with zipfile.ZipFile(archive) as z:
    for member in z.infolist():
        if member.is_dir():
            continue
        local = NATIVE / 'api35/extracted' / member.filename
        assert local.stat().st_size == member.file_size
        with z.open(member) as raw, local.open('rb') as extracted:
            assert hashlib.file_digest(raw, 'sha256').digest() == hashlib.file_digest(extracted, 'sha256').digest()
        member_count += 1
folder = NATIVE / 'api35/extracted'
raw_cases = reparse(folder)
verify_inputs(folder, 'api35-regression', bundle)
result = gate.validate_api35_regression(folder, SOURCE, REPO)
assert len(raw_cases) == 42 and sum(raw_cases.values()) == 40
must_pass = [
    ('dev.wut.browser.ProfileLocalizationDeviceTest', 'englishAndThaiExplainProfilesAndCancelDestructiveActions'),
    ('dev.wut.browser.SessionStoreDeviceTest', 'rejectedSavesCannotReplaceAnAcceptedRetirementCheckpoint')]
assert all(raw_cases.get(case) is True for case in must_pass)
report = {'reviewer': 'Agent 3 / qa_security', 'head': HEAD, 'source': SOURCE, 'tree': TREE,
          'run': 49426996803, 'attempt': 1, 'artifact': row, 'originalMembersVerified': member_count,
          'unchangedValidators': ['reparse', 'verify_inputs', 'validate_api35_regression'],
          'validatorSourceHashes': {name: sha(REPO / 'scripts' / name) for name in
                                   ('android_shards.py', 'verify-release-evidence.py', 'parse-instrumentation.py')},
          'result': result, 'reviewedRegressionCasesPassed': [list(case) for case in must_pass],
          'scope': 'Fresh full original API35 regression evidence; canonical and overall CI qualification remain separate.'}
(BASE / 'api35-independent-review.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps({'actualBuildBundle': 'passed', 'api35': 'passed', 'cases': 42, 'passed': 40,
                  'allowedSkips': 2, 'originalMembersVerified': member_count}))
