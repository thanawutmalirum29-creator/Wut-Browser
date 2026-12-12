#!/usr/bin/env python3
"""Root review of archived CI evidence. No app/browser/CI is executed."""
from pathlib import Path, PurePosixPath
import hashlib, json, stat, sys, datetime
from zipfile import ZipFile

root = Path('/workspace/shared/wut-x86-ci-f621894')
out = Path('/workspace/shared/wut-x86-root-review-v2')
out.mkdir(exist_ok=False)
sha = lambda b: hashlib.sha256(b).hexdigest()
api_path = Path('/workspace/shared/wut-x86-root-api.json')
api = json.loads(api_path.read_text())
assert api['source']['sha'] == 'f62189434904305d92d0e55a0709af8d84ada97d'
assert api['source']['tree']['sha'] == '8d1ac6cb60caccf1664007e590b09ed91e0aaea5'
archive = Path('/workspace/shared/wut-x86-ci-f621894-evidence.zip')
data = archive.read_bytes()
assert len(data) == 1275969 and sha(data) == '77e68d6b0d5e800416ebfa068db890436525c027521bf39ab2e8e694e8566957'
manifest_bytes = (root/'MANIFEST.json').read_bytes()
assert sha(manifest_bytes) == 'a05389cbda45d702fbfe1884a6063e7a1251534516ebb469927321510e728fa0'
manifest = json.loads(manifest_bytes)
with ZipFile(archive) as z:
    assert z.testzip() is None
    entries = z.infolist()
    assert len(entries) == 64 and len(set(z.namelist())) == 64
    for entry in entries:
        assert not entry.filename.startswith('/') and '..' not in PurePosixPath(entry.filename).parts
        assert not stat.S_ISLNK(entry.external_attr >> 16) and not entry.flag_bits & 1
    assert set(z.namelist()) == {'MANIFEST.json'} | {f['path'] for f in manifest['files']}
    assert z.read('MANIFEST.json') == manifest_bytes
    for f in manifest['files']:
        b=z.read(f['path'])
        assert len(b)==f['bytes'] and sha(b)==f['sha256'] and b==(root/'bundle'/f['path']).read_bytes()
assert manifest['fileCount']==63 and sum(f['bytes'] for f in manifest['files'])==1926516

# Reuse the fully read native-evidence validator while substituting the root's
# fresh API responses and a new output file. Original native receipts stay intact.
original_path=root/'verify_evidence.py'
source=original_path.read_text()
old="run = read(root/'run-api.json'); jobs = read(root/'jobs-api.json')['jobs']; artifacts = read(root/'artifacts-api.json')['artifacts']"
new="fresh_api = read(pathlib.Path('/workspace/shared/wut-x86-root-api.json')); run=fresh_api['run']; jobs=fresh_api['jobs']['jobs']; artifacts=fresh_api['artifacts']['artifacts']"
assert source.count(old)==1
source=source.replace(old,new)
old_output="(root/'independent-ci-verification.json').write_text"
assert source.count(old_output)==1
source=source.replace(old_output,"pathlib.Path('/workspace/shared/wut-x86-root-review-v2/raw-witness-verification.json').write_text")
repro=out/'verify-native-witnesses.py';repro.write_text(source)
sys.argv=[str(repro),'--root',str(root),'--repo','/workspace/scratch/42faeb953c7a/Wut-Browser-web-x86-guest']
exec(compile(source,str(repro),'exec'),{'__name__':'__main__','__file__':str(repro)})
raw_path=out/'raw-witness-verification.json';raw=json.loads(raw_path.read_text())
assert raw['jobsPassed']==4 and raw['rawReports']==4 and raw['reportedAssertionTotal']==293
receipt={'schema':1,'status':'accepted-isolated-prototype-ci','reviewer':'root','recordedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),
 'source':api['source']['sha'],'tree':api['source']['tree']['sha'],'runId':49031531873,'freshApiSha256':sha(api_path.read_bytes()),
 'compactArchive':{'bytes':len(data),'sha256':sha(data),'entries':64,'manifestPayloadFiles':63,'allBytesVerified':True},
 'originalApiArchives':4,'originalMembers':32,'sourceFilesVerified':65,'rawReports':4,'hostAssertions':44,'browserBehaviorAssertions':186,'browserRepeatedHashAssertions':63,
 'nativeWitnesses':raw['engines'],'originalValidatorSha256':sha(original_path.read_bytes()),'adaptedValidatorSha256':sha(repro.read_bytes()),'rawWitnessVerificationSha256':sha(raw_path.read_bytes()),
 'historyPreserved':'Both original local failed147 runs, original local207 qualification and original CI receipt retained byte-for-byte in compact manifest.',
 'scope':raw['scope'],'notTested':raw['notTested'],'testsRerun':False,'mainOrProductionChanged':False}
(out/'ROOT_REVIEW.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps({'rootReview':str(out/'ROOT_REVIEW.json'),'sha256':sha((out/'ROOT_REVIEW.json').read_bytes()),'jobsPassed':4,'rawReports':4},indent=2))
