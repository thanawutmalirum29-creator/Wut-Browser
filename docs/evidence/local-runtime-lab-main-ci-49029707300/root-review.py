from pathlib import Path, PurePosixPath
import json, hashlib, zipfile, datetime, importlib.util, posixpath

sha = lambda b: hashlib.sha256(b).hexdigest()
api = json.loads(Path('/workspace/shared/wut-independent-ci-api-20261213.json').read_text())
bases = {'download': Path('/workspace/shared/wut-download-ci-74ff831'), 'main_web': Path('/workspace/shared/wut-lab-main-ci-2d9dabc/web'), 'main_prototype': Path('/workspace/shared/wut-lab-main-ci-2d9dabc/prototype')}
review = {'schema': 1, 'kind': 'Independent root evidence review; no product tests rerun', 'recordedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'archives': [], 'rawReports': [], 'bundles': []}
for key, base in bases.items():
    for item in api[key]['artifacts']:
        archive = base / 'archives' / (str(item['id']) + '.zip' if key == 'main_web' else item['name'] + '.zip')
        data = archive.read_bytes()
        assert len(data) == item['size_in_bytes'] and 'sha256:' + sha(data) == item['digest'] and not item['expired']
        lane = item['name'].removeprefix('wut-runtime-prototype-').split('-')[0] if key != 'main_web' else str(item['id'])
        with zipfile.ZipFile(archive) as z:
            names = z.namelist(); assert len(names) == len(set(names)) and z.testzip() is None
            count = 0
            for n in names:
                info = z.getinfo(n); p = PurePosixPath(n)
                assert not p.is_absolute() and '..' not in p.parts and '\\' not in n and (info.external_attr >> 16) & 0o170000 != 0o120000
                if info.is_dir(): continue
                b = z.read(n); original = base / 'raw' / lane / n
                assert original.read_bytes() == b
                count += 1
                if n.endswith('report.json'):
                    q = json.loads(b)
                    review['rawReports'].append({'group': key, 'archive': item['id'], 'path': n, 'sha256': sha(b), 'status': q.get('status'), 'assertions': q.get('assertions')})
        review['archives'].append({'group': key, 'id': item['id'], 'sha256': sha(data), 'bytes': len(data), 'verifiedOriginalEntries': count})

for folder, archive_path in [(bases['download'], Path('/workspace/shared/wut-download-ci-74ff831-evidence.zip')), (bases['main_web'].parent, Path('/workspace/shared/wut-lab-main-2d9dabc-evidence.zip'))]:
    manifest_bytes = (folder / 'MANIFEST.json').read_bytes(); m = json.loads(manifest_bytes)
    assert len(m['files']) == m['fileCount']
    with zipfile.ZipFile(archive_path) as z:
        assert z.testzip() is None
        assert set(z.namelist()) == {'MANIFEST.json'} | {r['path'] for r in m['files']}
        assert z.read('MANIFEST.json') == manifest_bytes
        total = 0
        for r in m['files']:
            b = z.read(r['path']); assert b == (folder / r['path']).read_bytes()
            assert len(b) == r['bytes'] and sha(b) == r['sha256']; total += len(b)
        assert total == m['totalBytes']
    review['bundles'].append({'path': str(archive_path), 'bytes': archive_path.stat().st_size, 'sha256': sha(archive_path.read_bytes()), 'payloadFiles': m['fileCount'], 'entries': m['fileCount'] + 1})

# Re-read the actual CI download observations and source hashes using the already
# reviewed witness contract, without changing a frozen receipt or running tests.
repo = Path('/workspace/scratch/42faeb953c7a/Wut-Browser-web-download-manager')
def source_bytes(path):
    path = posixpath.normpath(path)
    assert path.startswith('web/') and '..' not in PurePosixPath(path).parts
    return (repo / path).read_bytes()
source_hashes = {}
def hashes(h, directory):
    for rel, expected in h.items():
        path = posixpath.normpath('web/experiments/' + directory + '/' + rel)
        assert sha(source_bytes(path)) == expected; source_hashes[path] = expected
spec = importlib.util.spec_from_file_location('wut_download_witness', bases['download'] / 'download_witnesses.py')
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
reports, witnesses, host = module.verify_downloads(bases['download'], hashes, source_bytes)
review['downloadWitnesses'] = witnesses
review['downloadSourceFiles'] = len(source_hashes)
review['downloadHostAssertions'] = host['assertions']
review['downloadBehaviorAssertionsPerEngine'] = [r['engineAssertions'] for r in reports]
failed = [r for r in review['rawReports'] if r['status'] == 'failed']
assert len(failed) == 1 and failed[0]['group'] == 'main_prototype' and failed[0]['path'] == 'coordinator/report.json'
review['preservedFailure'] = failed[0]
review['overallReleaseGate'] = 'blocked by original main Firefox Coordinator failure; not converted to a pass'
review['downloadGate'] = 'passed isolated prototype; not a main or Production feature'
review['testsRerun'] = False
review['status'] = 'evidence review passed; product release gate remains blocked'
out = Path('/workspace/shared/wut-main-download-ROOT_REVIEW.json');out.write_text(json.dumps(review,indent=2)+'\n')
print(json.dumps({'path':str(out),'sha256':sha(out.read_bytes()),'apiArchives':len(review['archives']),'entries':sum(r['verifiedOriginalEntries'] for r in review['archives']),'rawReports':len(review['rawReports']),'bundles':review['bundles'],'preservedFailure':failed,'status':review['status']},indent=2))
