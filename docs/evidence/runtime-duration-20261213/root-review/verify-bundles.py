import hashlib
import json
import posixpath
import subprocess
import zipfile
from datetime import datetime, timezone
from pathlib import Path

out = Path('/workspace/shared/wut-duration-root-review-20261213')
api = {r['name']: r['value'] for r in json.loads((out / 'remote-api.json').read_text())['requests']}
sha = lambda b: hashlib.sha256(b).hexdigest()
gitroot = '/workspace/scratch/42faeb953c7a/Wut-Browser'
native = json.loads((out / 'native-saves-review.json').read_text())
results = []
for key, name, archive_sha in [
    ('b8', 'wut-duration-b8-60m-49027015675', '0ed630793b28e293032ccbfdf49fe16005f7c51b191eb6ffd222b8a422e4a6bf'),
    ('f1', 'wut-duration-f1-30m-49030085551', '066b5fb1984f5244eaca482f6a082a16f317aba748e0299596f87cd1b2f09c57'),
]:
    folder = Path('/workspace/shared') / name
    receipt = json.loads((folder / 'independent-duration-verification.json').read_text())
    manifest = json.loads((folder / 'MANIFEST.json').read_text())
    compact = Path(str(folder) + '-evidence.zip')
    assert sha(compact.read_bytes()) == archive_sha
    with zipfile.ZipFile(compact) as z:
        assert z.testzip() is None
        assert len(z.namelist()) == len(set(z.namelist())) == manifest['fileCount'] + 1
        assert z.read('MANIFEST.json') == (folder / 'MANIFEST.json').read_bytes()
        for entry in manifest['files']:
            path = entry['path']; assert not path.startswith('/') and '..' not in Path(path).parts
            body = z.read(path)
            assert body == (folder / 'bundle' / path).read_bytes(), path
            assert (len(body), sha(body)) == (entry['bytes'], entry['sha256']), path
    artifacts = api[key + 'artifacts']['artifacts']
    actual = next(a for a in artifacts if a['id'] == receipt['artifact']['id'])
    original = folder / 'archives' / (str(actual['id']) + '.zip')
    assert original.stat().st_size == actual['size_in_bytes'] == receipt['artifact']['bytes']
    assert 'sha256:' + sha(original.read_bytes()) == actual['digest']
    assert actual['workflow_run']['head_sha'] == receipt['sourceCommit']
    with zipfile.ZipFile(original) as z:
        assert z.testzip() is None
        entries = [item for item in z.infolist() if not item.is_dir()]
        assert len(entries) == receipt['artifact']['originalFileEntries']
        assert len(set(item.filename for item in entries)) == len(entries)
        for entry in entries:
            assert '..' not in Path(entry.filename).parts
            assert z.read(entry) == (folder / 'raw' / entry.filename).read_bytes()
    if key == 'b8':
        run = api['b8run']; assert run['status'] == 'completed' and run['conclusion'] == 'success'
        assert run['head_sha'] == receipt['sourceCommit']
    else:
        job = next(j for j in api['f1jobs']['jobs'] if j['id'] == receipt['jobId'])
        assert job['status'] == 'completed' and job['conclusion'] == 'success'
        assert job['head_sha'] == receipt['sourceCommit']
        assert all(s['conclusion'] == 'success' for s in job['steps'])
    config = json.loads((folder / 'verification-config.json').read_text())
    local = config['localCommit']
    tree = subprocess.check_output(['git', 'rev-parse', local + '^{tree}'], cwd=gitroot, text=True).strip()
    assert tree == receipt['sourceTree']
    assert (folder / 'raw/source-sha.txt').read_text().strip() == receipt['sourceCommit']
    assert (folder / 'raw/source-tree-sha.txt').read_text().strip() == tree
    source = json.loads((folder / 'source-provenance-verification.json').read_text())
    for relative, expected in source['harnessHashes'].items():
        path = posixpath.normpath('web/' + relative)
        body = subprocess.check_output(['git', 'show', local + ':' + path], cwd=gitroot)
        assert sha(body) == expected, path
    inventory_bytes = (folder / 'raw/evidence/distribution-inventory.json').read_bytes()
    inventory = json.loads(inventory_bytes)
    report = json.loads((folder / 'raw/evidence/report.json').read_text())
    assert sha(inventory_bytes) == report['snapshotManifestSha256']
    if key == 'b8':
        reference = Path('/workspace/shared/wut-web-publication-0.2.0/downloads/wut-web-0.2.0-static.zip')
        assert sha(reference.read_bytes()) == '79457148b6c543ffdc182a4519be392e774f48d6d8a39aba41cad060f323bb75'
        with zipfile.ZipFile(reference) as z:
            assert set(z.namelist()) == set(inventory['files'])
            for path, digest in inventory['files'].items(): assert sha(z.read(path)) == digest, path
    else:
        reference = Path('/workspace/shared/wut-lab-main-ci-f99739f/web/raw/16641241867/dist')
        paths = {str(p.relative_to(reference)) for p in reference.rglob('*') if p.is_file()}
        assert paths == set(inventory['files'])
        for path, digest in inventory['files'].items(): assert sha((reference / path).read_bytes()) == digest, path
    witness = next(item for item in native['results'] if item['folder'] == name)
    assert witness['allSaveFilesVerified'] == receipt['allSaveFilesVerified']
    results.append({'sourceCommit': receipt['sourceCommit'], 'runId': receipt['runId'], 'jobId': receipt['jobId'], 'build': receipt['build'],
                    'minutes': receipt['minutes'], 'actualElapsedMs': receipt['actualElapsedMs'], 'compactSha256': archive_sha,
                    'compactPayloadFilesVerified': manifest['fileCount'], 'originalArtifactFilesVerified': len(entries),
                    'originalArtifactSha256': sha(original.read_bytes()), 'distributionFilesVerified': len(inventory['files']),
                    'allSaveFilesVerified': witness['allSaveFilesVerified'], 'timedSavesVerified': witness['timedSavesVerified'],
                    'status': 'root-independent-archive-source-and-native-evidence-accepted'})
review = {'schema': 1, 'verifiedAt': datetime.now(timezone.utc).isoformat(), 'results': results,
          'rootApiSha256': sha((out / 'remote-api.json').read_bytes()), 'nativeSaveReviewSha256': sha((out / 'native-saves-review.json').read_bytes()),
          'scope': 'No tests rerun. Reviewed actual ZIP/API/source/build/save/visibility/event data. b8=60minutes and f1=30minutes only. f1 independent60/120 remain pending and no new release is authorized by this review.',
          'reviewerInventoryCorrection': 'Original review code omitted eight new-worker save files, then was corrected against the original harness call and original files. Both versions and explanation preserved. Original reports and tests unchanged.'}
(out / 'ROOT_REVIEW.json').write_text(json.dumps(review, indent=2) + '\n')
print(json.dumps({'status': 'passed', 'sha256': sha((out / 'ROOT_REVIEW.json').read_bytes()), 'results': results}, indent=2))
