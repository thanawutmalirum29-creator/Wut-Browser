"""Read-only replay of original 8e4 CI component evidence; no jobs are executed."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import sys
import tempfile
import zipfile

BASE = Path(__file__).resolve().parent
# Keep the exact frozen source checkout explicit rather than following a live branch.
REPO = Path('/workspace/scratch/a3dade00c754/Wut-Browser-qualification-8e4')
HEAD = '8e4a54b947ee63d32b8259fc19135c77eb197c6e'
SOURCE = 'a1db52f94668656eac8ab89f61745c38ac028282'
TREE = 'd6bcaded77a253b497ef6c8922e10b3913d3cb4d'
RUN = 49426996803
os.chdir(REPO)
sys.path.insert(0, str(REPO / 'scripts'))
import desktop_evidence as desktop
import merge_evidence as merge

assert merge.git('rev-parse', 'HEAD', 'HEAD^{tree}').splitlines() == [SOURCE, TREE]
api = json.loads((BASE / 'host-desktop-live-api.json').read_text())
run = api['run']
assert (run['id'], run['run_attempt'], run['head_sha']) == (RUN, 1, HEAD)
assert len(api['jobs']['jobs']) == api['jobs']['total_count']
assert len({a['id'] for a in api['artifacts']['artifacts']}) == len(api['artifacts']['artifacts'])
# Use the public API rows as read-only transport input; all selection predicates
# below are the unchanged frozen Evidence methods, with no successful-row edits.
ev = merge.Evidence.__new__(merge.Evidence)
ev.run, ev.attempt, ev.latest_attempt = run, 1, 1
ev.jobs, ev.artifacts = api['jobs']['jobs'], api['artifacts']['artifacts']
ev.downloaded, ev._prior = {}, None

def file_sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def artifact(name):
    row = ev.artifact(name)
    path = BASE / f"original-{row['id']}.zip"
    assert path.stat().st_size == row['size_in_bytes']
    assert 'sha256:' + file_sha(path) == row['digest']
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        assert len(names) == len(set(names))
        assert 0 < sum(i.file_size for i in z.infolist()) <= 1024**3
        for name in names:
            part = Path(name)
            assert not part.anchor and '..' not in part.parts and part.parts
            assert '\\' not in name and ':' not in name
    return row, path

def source(platform=None):
    name = f'source-{platform}' if platform else 'source'
    row, path = artifact(name)
    with zipfile.ZipFile(path) as z:
        record = json.loads(z.read('source.json'))
    assert (record['run'], record['attempt'], record['commit'], record['tree']) == (RUN, 1, SOURCE, TREE)
    assert record['repository'] == merge.REPO and record['workflow'] == 'ci'
    assert record['platform'] == platform and record['mode'] == 'test'
    assert record['inputs'] == merge.inputs('ci', platform)
    if platform:
        desktop.validate_environment(platform, record['environment'])
    return row, record

def save(name, data):
    out = BASE / name
    out.write_text(json.dumps(data, indent=2) + '\n')
    print(json.dumps({'receipt': str(out), 'sha256': file_sha(out)}), flush=True)

validator_hashes = {name: file_sha(REPO / 'scripts' / name)
                    for name in ('merge_evidence.py', 'desktop_evidence.py')}
lane = sys.argv[1]
if lane == 'host':
    ev.require_jobs(['cloud-host'], check_image=True)
    ev.require_steps('cloud-host', ['Public Gateway, owner recovery and impaired network',
                                  'Verify relay-only video on loopback', 'Build and restart the container host',
                                  'Check Cloud Host evidence', 'Export the tested Docker image'])
    source_artifact, record = source()
    row, path = artifact('cloud-host')
    folder = BASE / 'cloud-host-1'
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if not name.endswith('/'):
                assert (folder / name).read_bytes() == z.read(name)
    result = desktop.validate_cloud_host(folder, SOURCE, TREE)
    save('host-independent-review.json', {'head': HEAD, 'testedSource': SOURCE, 'tree': TREE,
         'run': RUN, 'producerAttempt': 1, 'job': 152142134798, 'artifact': row,
         'sourceArtifact': source_artifact, 'source': record, 'checks': result,
         'unchangedValidators': validator_hashes, 'scope': 'Original component evidence only; overall CI is not qualified.'})
elif lane in ('linux', 'windows'):
    ev.require_steps(f'desktop-{lane}', ['Build Desktop packages', 'Launch and verify both installers',
                                       'Validate Desktop results', 'Exercise native tabs, host and failover'])
    source_artifact, record = source(lane)
    row, path = artifact(f'desktop-{lane}')
    # Exactly one temporary platform extraction is allowed by the caller. It is
    # removed after unchanged validators read every package and original report.
    with tempfile.TemporaryDirectory(prefix=f'verify-desktop-{lane}-', dir=BASE) as tmp:
        folder = Path(tmp)
        with zipfile.ZipFile(path) as z:
            z.extractall(folder)
        data = json.loads((folder / 'results.json').read_text())
        assert data['source'] == record
        result = desktop.report(folder, lane, True)
        assert result == data['checks']
        small = BASE / f'desktop-{lane}-1'
        small.mkdir(exist_ok=True)
        members = []
        for entry in sorted(folder.rglob('*')):
            if not entry.is_file():
                continue
            members.append({'name': entry.relative_to(folder).as_posix(),
                            'bytes': entry.stat().st_size, 'sha256': file_sha(entry)})
            if entry.stat().st_size <= 5 * 1024 * 1024:
                target = small / entry.relative_to(folder)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(entry, target)
    job = next(j for j in ev.jobs if j['name'] == f'desktop-{lane}')
    save(f'desktop-{lane}-independent-review.json', {'head': HEAD, 'testedSource': SOURCE, 'tree': TREE,
         'run': RUN, 'producerAttempt': 1, 'job': job['id'], 'artifact': row,
         'sourceArtifact': source_artifact, 'source': record, 'checks': result, 'originalMembers': members,
         'unchangedValidators': validator_hashes, 'temporaryExtractionRemoved': True,
         'scope': 'Original component evidence only; overall CI is not qualified.'})
elif lane == 'image':
    ev.require_jobs(['cloud-host'], check_image=True)
    row, path = artifact('cloud-image')
    host = json.loads((BASE / 'host-independent-review.json').read_text())
    with zipfile.ZipFile(path) as z:
        assert z.read('source.txt').decode().splitlines() == [SOURCE, TREE, 'v24.24.0']
        assert z.read('image.txt').decode().strip() == host['checks']['image']
        expected, name = z.read('SHA256SUMS').decode().strip().split()
        assert name == 'wut-cloud-host-0.2.1.docker.tar.gz'
        with z.open(name) as payload:
            actual = hashlib.file_digest(payload, 'sha256').hexdigest()
        assert actual == expected
        assert z.read('SHA256SUMS').decode().strip() == f'{actual}  {name}'
        assert z.read('container.log') == (BASE / 'cloud-host-1/container.log').read_bytes()
        assert ('Wut container smoke passed ' + host['checks']['image']) in z.read('container.log').decode().splitlines()
        members = [{'name': i.filename, 'bytes': i.file_size} for i in z.infolist()]
        small = BASE / 'cloud-image-1'; small.mkdir(exist_ok=True)
        for member in ('source.txt', 'image.txt', 'SHA256SUMS', 'container.log'):
            (small / member).write_bytes(z.read(member))
    save('image-independent-review.json', {'head': HEAD, 'testedSource': SOURCE, 'tree': TREE,
         'run': RUN, 'producerAttempt': 1, 'job': 152142134798, 'artifact': row,
         'image': host['checks']['image'], 'payloadName': name, 'payloadSha256': actual,
         'originalMembers': members, 'payloadExtractedOrExecuted': False,
         'containerLogExactlyMatchesValidatedHost': True,
         'scope': 'Docker bytes bound to the tested Host image; no local execution or overall qualification claim.'})
else:
    raise SystemExit('Expected host, linux, windows or image')
