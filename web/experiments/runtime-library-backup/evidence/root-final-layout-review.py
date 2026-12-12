import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

root = Path('/workspace/scratch/42faeb953c7a/Wut-Browser-web-library-backup/web/experiments/runtime-library-backup')
out = Path('/workspace/shared/wut-library-backup-viewport-root-review')
out.mkdir(exist_ok=False)
digest = lambda value: hashlib.sha256(value).hexdigest()
evidence = root / 'evidence-viewport'
manifest_bytes = (evidence / 'manifest.json').read_bytes()
assert digest(manifest_bytes) == '8ee8c15b9eb39dc63a9e606528f204ff42beebc718a34c299fbc44b0bbe961da'
manifest = json.loads(manifest_bytes)
for item in manifest['files']:
    actual = (evidence / item['path']).read_bytes()
    assert (len(actual), digest(actual)) == (item['bytes'], item['sha256']), item['path']
raw = (evidence / 'viewport-895-report.json').read_bytes()
assert digest(raw) == 'b7e4c418499f82786aaf48c8893bcca4165100e45d0f071f2731f350ded02081'
report = json.loads(raw)
assert report['status'] == 'passed' and report['assertions'] == 895
assert report['viewportLanguageCases'] == 24 and len(report['hashes']) == 25
for path, expected in report['hashes'].items():
    assert digest((root / path).read_bytes()) == expected, path
prior_bytes = (root / 'evidence/browser-qualified-282-report.json').read_bytes()
assert digest(prior_bytes) == '05aa9ba3f7f9bb241acd15d3cc3052067625c2d1243aff33afa340156224ab4f'
prior = json.loads(prior_bytes)
assert len(prior['hashes']) == 24
assert [path for path, value in prior['hashes'].items() if report['hashes'][path] != value] == ['style.css']
expected_cases = {(lang, width, height) for lang in ['th', 'en'] for width, height in [(375, 812), (812, 375), (768, 1024), (1024, 768)]}
engines = []
assert {engine['engine'] for engine in report['engines']} == {'chromium', 'firefox', 'webkit'}
for engine in report['engines']:
    assert engine['status'] == 'passed' and engine['assertions'] == 290
    assert len(engine['cases']) == 8 and engine['actualWorkerEvents'] == 0
    for field in ['pageErrors', 'consoleErrors', 'consoleWarnings', 'offOriginRequests', 'nonGetRequests']:
        assert engine[field] == [], field
    assert {(c['language'], c['viewport']['width'], c['viewport']['height']) for c in engine['cases']} == expected_cases
    for case in engine['cases']:
        assert case['sameDocument'] and case['sameFileObject']
        assert case['root']['scrollWidth'] <= case['root']['clientWidth']
        assert case['body']['scrollWidth'] <= case['body']['clientWidth']
        assert len(case['controls']) == 8
        for control in case['controls']:
            assert control['width'] >= 44 and control['height'] >= 44
            assert control['visible'] and not control['disabled']
            assert 0 <= control['left'] <= control['right'] <= case['root']['clientWidth']
        assert engine['setup']['sourceFile']['canonicalDataSha256'] in case['review']
        assert engine['setup']['sourceFile']['canonicalDataSha256'] in case['exportDetail']
        assert case['selectedFilename'] == engine['setup']['sourceFile']['name']
    engines.append({'engine': engine['engine'], 'version': engine['version'], 'cases': 8, 'minimumControlHeight': min(c['height'] for case in engine['cases'] for c in case['controls'])})
workflow = root.parents[2] / '.github/workflows/web-library-backup.yml'
assert digest(workflow.read_bytes()) == '3ca12f22d55bf4ee345effb828a518e559428dd94438edd5107dff0b80841115'
receipt = {
    'schema': 1, 'status': 'accepted-local-behavior-and-focused-final-layout',
    'verifiedAt': datetime.now(timezone.utc).isoformat(),
    'scope': 'Independent root review of original raw data and frozen source; no browser test rerun.',
    'manifestSha256': digest(manifest_bytes), 'payloadFilesVerified': len(manifest['files']),
    'rawSha256': digest(raw), 'assertions': 895, 'sourceInputs': 25,
    'priorFunctionalAssertions': 282, 'priorFunctionalSha256': digest(prior_bytes),
    'earlierFunctionalSourceDelta': {'unchanged': 23, 'changed': ['style.css']},
    'engines': engines, 'actualWindowUtc': [report['started'], report['finished']],
    'screenshotReview': 'Root opened both original Chromium PNGs. Thai narrow and English wide views wrap long labels/checksum, keep the chosen native filename within its control, and show two real saved records.',
    'nativeObjects': 'All24 layouts retain the exact Document and selected File object.',
    'workflowSha256': digest(workflow.read_bytes()),
    'remoteCI': 'Pending first isolated branch publication; not passed yet.',
    'limits': ['Desktop engines and viewport automation are not physical iOS/iPadOS/Safari or touch hardware.', 'No new backend/worker/storage migration/offline qualification is claimed by this layout run.', 'Earlier67/282/644 and first failed254 remain separate unchanged original reports.'],
}
(out / 'ROOT_REVIEW.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'status': receipt['status'], 'sha256': digest((out / 'ROOT_REVIEW.json').read_bytes()), 'manifestFiles': len(manifest['files']), 'engines': engines}, ensure_ascii=False))
