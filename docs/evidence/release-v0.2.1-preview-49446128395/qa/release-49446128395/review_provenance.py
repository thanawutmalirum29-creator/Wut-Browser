from pathlib import Path
import hashlib, json

root = Path(__file__).parent
load = lambda name: json.loads((root / name).read_text())
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
api = load('provenance-api-inputs.json')
proof = load('validate/printed-ci-evidence.json')
aggregate = load('aggregate/extracted/verified.json')
receipt = load('verify/extracted/receipt.json')
assets = load('verify/extracted/assets.json')
source = 'eefcbb041b2a285bc1145794867d6aa33c948ba8'
tree = '26aef40623b7afb5bad8d280fa76d1f26ba35428'
ci = api['ciRun']
assert ci['id'] == 49436365369 and ci['run_attempt'] == 2
assert ci['head_sha'] == source and ci['event'] == 'push' and ci['conclusion'] == 'success'
assert proof['source'] == proof['testedSource'] == source and proof['tree'] == tree
assert proof['runId'] == proof['mainRunId'] == ci['id']
assert proof['runAttempt'] == proof['mainRunAttempt'] == 2
assert proof['status'] == 'verified' and proof['releaseChannel'] == 'preview'
assert proof['cloudEndurance'] == 'verified'
assert proof['decision']['mode'] == 'test' and proof['decision']['attempt'] == 1
assert proof['decision']['commit'] == source and proof['decision']['tree'] == tree
live_artifacts = {x['name']: x for x in api['ciArtifacts']['artifacts']}
for name, row in proof['artifacts'].items():
    current = live_artifacts[name]
    assert current['id'] == row['id'] and current['digest'] == row['digest']
assert len(proof['artifacts']) == 22 and len(aggregate['artifacts']) == 20
assert proof['artifacts'] == dict(aggregate['artifacts'], **{
    'source-1': proof['artifacts']['source-1'],
    'ci-verification-2': proof['artifacts']['ci-verification-2']})
current_jobs = {x['id']: x for x in api['ciJobs']['jobs']}
assert len(current_jobs) == len(proof['jobs']) == 25
for row in proof['jobs']:
    assert all(current_jobs[row['id']][k] == v for k, v in row.items())
assert aggregate['source'] == source and aggregate['tree'] == tree
assert aggregate['runId'] == ci['id'] and aggregate['attempt'] == 2
assert aggregate['channel'] == 'preview' and aggregate['reused'] == {}
assert aggregate['fullSuite'] == proof['fullSuite']
assert aggregate['api35Regression'] == proof['api35Regression']['summary']
assert aggregate['cloudPlay'] == proof['cloudPlay'] and aggregate['cloudHost'] == proof['cloudHost']
assert len(aggregate['shadowComparison']['devices']) == 8
assert aggregate['shadowComparison']['equivalentInventory'] is True
assert len(aggregate['negativeControls']) == 18
assert [(r['streams'], r['minutes']) for r in proof['cloudPlay']] == [(1,0),(2,0),(4,0),(6,0),(8,0),(8,30),(8,60)]
long_runs = []
for row in proof['cloudPlay'][-2:]:
    assert row['durationMs'] >= row['minutes'] * 60_000 and len(row['totals']) == 8
    long_runs.append({k: row[k] for k in ['streams','minutes','durationMs','reportSha256']} | {
        'frames': sum(x['frames'] for x in row['totals']),
        'bytes': sum(x['bytes'] for x in row['totals']), 'actualProducerAttempt': 1})
for platform, row in proof['desktop'].items():
    assert row['source']['commit'] == source and row['source']['run'] == ci['id']
    assert row['source']['attempt'] == 1 and row['source']['mode'] == 'test'
    assert row['checks']['tests'] == 72 and len(row['checks']['installers']) == 2
    for check in ['app','network']:
        assert len(row['checks'][check]) == 1 and row['checks'][check][0]['status'] == 'passed'
    for installer in row['checks']['installers']:
        assert installer['status'] == 'passed'
    for name, sha in row['checks']['sha256'].items():
        assert assets[name] == 'sha256:' + sha
assert assets[proof['container']['file']] == 'sha256:' + proof['container']['sha256']
assert assets['ci-evidence.json'] == 'sha256:' + digest(root/'validate/printed-ci-evidence.json')
assert len(assets) == 19
assert receipt['stage'] == 'verify' and receipt['attempt'] == 1
assert receipt['context']['source'] == source and receipt['context']['tree'] == tree
assert receipt['context']['channel'] == 'preview' and receipt['context']['tag'] == 'v0.2.1-preview'
assert receipt['context']['run'] == 49446128395 and receipt['context']['ci'] == ci['id']
assert receipt['files'] == {'assets.json': digest(root/'verify/extracted/assets.json')}
release_artifacts = {x['id']: x for x in api['releaseArtifacts']['artifacts']}
release_jobs = {x['id']: x for x in api['releaseJobs']['jobs']}
assert set(receipt['parents']) == {'source','package','build','validate','sign','upgrade','assemble'}
for stage, parent in receipt['parents'].items():
    artifact = release_artifacts[parent['artifact']]
    job = release_jobs[parent['job']]
    assert parent['attempt'] == 1 and artifact['digest'] == parent['digest']
    assert artifact['name'] == f'release-{stage}-1'
    assert artifact['workflow_run']['id'] == receipt['context']['run']
    assert artifact['workflow_run']['head_sha'] == source
    assert job['name'] == stage and job['conclusion'] == 'success' and job['head_sha'] == source
assert receipt['tested'] == [
    ['web', 49436365378, 1, source, 'push'],
    ['web-experiments', 49436365366, 1, source, 'push'],
    ['web-experiments', 49435735048, 1, 'bf13d1eec3eb499d077d9f62700a5a355a4c11ff', 'pull_request'],
    ['ci', ci['id'], 2, source, 'push']]
for row in api['expectedSavedFiles']:
    path = root / row['path']
    assert path.stat().st_size == row['bytes'] and digest(path) == row['sha256']
result = {
    'status':'passed', 'reviewer':'independent QA Agent 3', 'source':source, 'tree':tree,
    'releaseRunId':49446128395, 'releaseAttempt':1, 'ciRunId':ci['id'], 'ciLatestAttempt':2,
    'checks':{'ciArtifactsBound':22,'aggregateComponentInputs':20,'currentJobRowsBound':25,
              'shadowLanes':8,'negativeControls':18,'cloudMeasurements':7,'releaseParentStages':7,
              'verifyInventoryAssets':19,'desktopTestsPerPlatform':72},
    'longRuns':long_runs,
    'sourceReceiptProducerAttempt':1, 'localizationProducerAttempt':2,
    'otherComponentProducerAttempt':1,
    'actualRuntimeExecution':{'run':49435735048,'attempt':1,'event':'pull_request'},
    'locallyDownloadedOriginals':[
        {'artifact':16836600651,'sha256':digest(root/'aggregate/original-16836600651.zip')},
        {'artifact':16837485403,'sha256':digest(root/'verify/original-16837485403.zip')}],
    'printedCiEvidence':{'sha256':digest(root/'validate/printed-ci-evidence.json'),
                         'matchesVerifiedReleaseAsset':True,'originalLogLines':api['printedLogRange']},
    'scope':'Independent identity/content comparison against original small aggregate/verify ZIPs, exact release assets inventory, decoded original logs and GitHub API snapshots. The shipped CI aggregate and release validators actually executed remotely on the frozen source.',
    'reviewerSetupCorrection':'The initial supplementary review script assumed Desktop app/network records were objects and raised TypeError before acceptance. They are one-element arrays in the original proof; the script now requires exactly one passing record in each. No product, shipped validator or proof was changed.',
    'limits':['No repeated product test or endurance execution was performed for this review.',
              'The 955,868,397-byte release-validate ZIP was not downloaded locally. Its ci-evidence.json was recovered from printed stdout and matches the independently verified release asset SHA256 exactly.',
              'Full release artifact graph was validated by the shipped remote verify stage; this local review binds every parent ID/digest and successful original job without downloading every large ZIP.',
              'Original localization attempt1 setup failure remains a failure; copied attempt2 rows are not new endurance/native executions.',
              'Manual menu/network appearance is covered by separate actual-image QA receipts for canonical/API35/localization2, not by the machine boolean.',
              'This evidence does not prove new owner P0 twenty-cycle fullscreen, physical Windows keyboard/IME, or real-phone/Internet acceptance.']}
out = root / 'release-provenance-independent-review.json'
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'status':'passed','receipt':str(out),'sha256':digest(out),'checks':result['checks']}))
