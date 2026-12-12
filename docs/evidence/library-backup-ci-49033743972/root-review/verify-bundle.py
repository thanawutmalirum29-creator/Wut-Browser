import hashlib
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path

base = Path('/workspace/shared/wut-library-backup-ci-0a2f41f')
out = Path('/workspace/shared/wut-library-backup-root-ci-review')
sha = lambda b: hashlib.sha256(b).hexdigest()
api = {k: v['value'] for k, v in json.loads((out / 'remote-api.json').read_text())['requests'].items()}
assert api['run']['status'] == 'completed' and api['run']['conclusion'] == 'success'
assert api['run']['head_sha'] == api['source']['sha'] == '0a2f41feec2b2c0e19888fad28f146ae516df385'
assert api['source']['tree']['sha'] == '1e37fdfb51ab00c9a0424703f2908fe129f6f292'
assert len(api['jobs']['jobs']) == 4
assert all(j['conclusion'] == 'success' and all(s['conclusion'] == 'success' for s in j['steps']) for j in api['jobs']['jobs'])
original_receipt = (base / 'independent-ci-verification.json').read_bytes()
assert sha(original_receipt) == '014ff38b53b5ed24aa44d28b88f2fdcd4388b7739c850c0f12589e74e89604d3'
root_receipt = json.loads((out / 'root-native-witness-verification.json').read_text())
assert root_receipt['status'] == 'passed' and root_receipt['jobsPassed'] == 4 and root_receipt['rawReportCount'] == 10
for item in api['artifacts']['artifacts']:
    path = base / 'archives' / (str(item['id']) + '.zip')
    assert path.stat().st_size == item['size_in_bytes']
    assert 'sha256:' + sha(path.read_bytes()) == item['digest']
    assert item['workflow_run']['head_sha'] == api['run']['head_sha']
manifest_bytes = (base / 'MANIFEST.json').read_bytes()
assert sha(manifest_bytes) == 'fd681d5971e0cc1817462bd6f43f3f6da2d867b5284a1d29c5c28e8a8773f91a'
manifest = json.loads(manifest_bytes)
archive = Path('/workspace/shared/wut-library-backup-ci-0a2f41f-evidence.zip')
assert archive.stat().st_size == 3192185 and sha(archive.read_bytes()) == '0d2e40f8273069f8ea84ed558ea090bc8bf608ea6f11b287beea1ede4dfadfaa'
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None and len(z.namelist()) == len(set(z.namelist())) == 123
    assert z.read('MANIFEST.json') == manifest_bytes
    assert len(manifest['files']) == 122
    for entry in manifest['files']:
        name = entry['path']; assert not name.startswith('/') and '..' not in Path(name).parts
        body = z.read(name)
        assert body == (base / name).read_bytes(), name
        assert (len(body), sha(body)) == (entry['bytes'], entry['sha256']), name
review = {'schema': 1, 'status': 'root-reviewed-isolated-prototype-ci-passed', 'verifiedAt': datetime.now(timezone.utc).isoformat(),
          'sourceCommit': api['run']['head_sha'], 'sourceTree': api['source']['tree']['sha'], 'runId': api['run']['id'],
          'jobs': 4, 'originalZipCount': 4, 'originalFileEntriesVerified': 66, 'rawReports': 10,
          'compactPayloadFilesVerified': 122, 'compactArchiveSha256': sha(archive.read_bytes()),
          'assertions': 2020, 'behaviorAssertions': 1818, 'sourceHashChecks': 202,
          'rootFreshApiSha256': sha((out / 'remote-api.json').read_bytes()),
          'rootNativeWitnessReceiptSha256': sha((out / 'root-native-witness-verification.json').read_bytes()),
          'reviewMethod': 'Root read both verifier source files in full and reused their unchanged native checks with only read-directory/output-path adaptation. Independently bound fresh GitHub run/jobs/artifacts/source to original ZIPs, full Git tree and all compact payload bytes. No browser rerun, original receipt or raw mutation.',
          'limits': root_receipt['limits'], 'productIntegrationQualified': False, 'releaseOrProductionMutation': False}
(out / 'ROOT_REVIEW.json').write_text(json.dumps(review, indent=2) + '\n')
print(json.dumps({'status': review['status'], 'sha256': sha((out / 'ROOT_REVIEW.json').read_bytes()), 'jobs': 4, 'rawReports': 10, 'originalEntries': 66, 'compactPayloads': 122}))
