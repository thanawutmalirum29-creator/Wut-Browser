#!/usr/bin/env python3
"""Verify downloaded original CI bytes and native witnesses; never rerun tests."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path, PurePosixPath
import posixpath
import subprocess
import zipfile
from library_witnesses import verify_library

parser = argparse.ArgumentParser()
parser.add_argument('--repo', required=True)
parser.add_argument('--source-ref', help='Equivalent published commit can replace the local reviewed commit; full tree must match.')
args = parser.parse_args()
base = Path('/workspace/shared/wut-library-backup-ci-0a2f41f')
read = lambda rel: json.loads((base / rel).read_text())
sha = lambda b: hashlib.sha256(b).hexdigest()
source = read('source-binding.json')
commit = args.source_ref or source['reviewedLocalCommit']

def git(*parts):
    return subprocess.check_output(['git', '-C', args.repo, *parts])

def source_bytes(path):
    path = posixpath.normpath(path)
    assert not path.startswith('/') and '..' not in PurePosixPath(path).parts
    return git('show', commit + ':' + path)

def check_hashes(values, directory):
    for name, expected in values.items():
        assert sha(source_bytes('web/experiments/' + directory + '/' + name)) == expected, name

def successful_command(receipt):
    assert receipt['status'] == 'completed' and receipt['exitCode'] == 0 and receipt['stderr'] == ''
    assert receipt['linearMemoryBytes'] == 65536 and receipt['filesystem'] is False and receipt['network'] is False
    assert receipt['granted'] == ['stdout', 'stderr', 'exit'] and receipt['workerId'] != receipt['id']
    assert receipt['outputBytes'] == len(receipt['stdout'].encode())
    assert receipt['moduleSha256'] in ['cf006afadce9f0bad6609213c1f7bf8c80ca1ac59973b262cd3752cc484cf0fd',
                                      'b43f87b7f42256de76bf4c241415d6a18e0c1e80986f57872622677d479c68d1']

def native_canonical_sha(raw):
    # Node's actual JSON.stringify, not a reimplementation or product decoder.
    command = "const fs=require('node:fs'),c=require('node:crypto'),v=JSON.parse(fs.readFileSync(0,'utf8')); process.stdout.write(c.createHash('sha256').update(JSON.stringify({format:v.format,schema:v.schema,rows:v.rows})).digest('hex'))"
    return subprocess.check_output(['node', '-e', command], input=raw).decode()

run, jobs, artifacts = read('run-api.json'), read('jobs-api.json')['jobs'], read('artifacts-api.json')['artifacts']
assert run['id'] == 49033743972 and run['run_attempt'] == 1 and run['event'] == 'push'
assert run['head_sha'] == source['sourceCommit'] == '0a2f41feec2b2c0e19888fad28f146ae516df385'
assert run['head_branch'] == source['headBranch'] == 'feature/web-library-backup-prototype'
assert run['status'] == 'completed' and run['conclusion'] == 'success'
assert len(jobs) == len(artifacts) == 4
assert all(j['status'] == 'completed' and j['conclusion'] == 'success' and j['run_id'] == run['id'] for j in jobs)
assert all(s['conclusion'] == 'success' for j in jobs for s in j['steps'])
tree = git('rev-parse', commit + '^{tree}').decode().strip()
assert tree == source['sourceTree'] == source['reviewedLocalTree'] == source['remoteTreeApi']['sha']
assert source['remoteTreeApi']['truncated'] is False
assert sha((base / 'source-publication-verification.json').read_bytes()) == source['sourcePublicationSha256']
experiments_tree = git('rev-parse', commit + ':web/experiments').decode().strip()
source_prefixes = ['web/experiments/' + p for p in ['runtime-library-backup', 'runtime-library', 'runtime-coordinator', 'wasi-packages', 'wasi-preview1']]
tracked = set(git('ls-tree', '-r', '--name-only', commit, '--', *source_prefixes).decode().splitlines())
assert len(tracked) == 123
for item in source['remoteSelectedBlobs']:
    b = source_bytes(item['path'])
    assert len(b) == item['size'] and hashlib.sha1(b'blob ' + str(len(b)).encode() + b'\0' + b).hexdigest() == item['sha']
assert {v['path'] for v in source['remoteSelectedBlobs']} == tracked | {'.github/workflows/web-library-backup.yml', 'web/package.json', 'web/package-lock.json'}

archive_rows, original_entries = [], []
for item in artifacts:
    assert item['workflow_run']['id'] == run['id'] and item['workflow_run']['head_sha'] == run['head_sha']
    assert item['workflow_run']['head_branch'] == run['head_branch'] and item['expired'] is False
    lane = item['name'].removeprefix('wut-library-backup-').removesuffix('-' + run['head_sha'])
    assert lane in ['host', 'chromium', 'firefox', 'webkit']
    archive_path = base / 'archives' / (str(item['id']) + '.zip')
    data = archive_path.read_bytes()
    assert len(data) == item['size_in_bytes'] and 'sha256:' + sha(data) == item['digest']
    with zipfile.ZipFile(archive_path) as archive:
        names = archive.namelist()
        assert len(names) == len(set(names)) == {'host': 6, 'chromium': 22, 'firefox': 19, 'webkit': 19}[lane]
        assert archive.testzip() is None
        for name in names:
            info = archive.getinfo(name)
            path = PurePosixPath(name)
            assert not path.is_absolute() and '..' not in path.parts and '\\' not in name
            assert not info.is_dir() and ((info.external_attr >> 16) & 0o170000) != 0o120000
            b = archive.read(name)
            saved = base / 'raw' / lane / name
            assert saved.read_bytes() == b
            original_entries.append({'path': str(saved.relative_to(base)), 'bytes': len(b), 'sha256': sha(b)})
    folder = base / 'raw' / lane
    assert (folder / 'source-sha.txt').read_text().strip() == run['head_sha']
    assert (folder / 'experiments-tree-sha.txt').read_text().strip() == experiments_tree
    assert (folder / 'node-version.txt').read_text().strip() == 'v24.24.0'
    observed = {}
    for line in (folder / 'source-sha256.txt').read_text().splitlines():
        expected, rel = line.split(None, 1)
        assert rel not in observed and sha(source_bytes(rel)) == expected, rel
        observed[rel] = expected
    assert set(observed) == tracked
    wf_hash, wf_path = (folder / 'workflow-sha256.txt').read_text().strip().split(None, 1)
    assert wf_path == '.github/workflows/web-library-backup.yml'
    assert wf_hash == sha(source_bytes(wf_path)) == '3ca12f22d55bf4ee345effb828a518e559428dd94438edd5107dff0b80841115'
    if lane != 'host':
        deps = {}
        for line in (folder / 'dependency-sha256.txt').read_text().splitlines():
            expected, rel = line.split(None, 1)
            assert sha(source_bytes(rel)) == expected
            deps[rel] = expected
        assert set(deps) == {'web/package.json', 'web/package-lock.json'}
    archive_rows.append({'lane': lane, 'id': item['id'], 'name': item['name'], 'bytes': len(data), 'sha256': sha(data), 'entries': len(names),
                         'crcPassed': True, 'sourceIdentityPassed': True, 'trackedSourceHashes': len(observed), 'createdAt': item['created_at'], 'expiresAt': item['expires_at']})
assert sorted(a['lane'] for a in archive_rows) == ['chromium', 'firefox', 'host', 'webkit']
assert len(original_entries) == 66

reports, backup_witnesses, viewport_witnesses = [], [], []
host = read('raw/host/host/report.json')
assert host['status'] == 'passed' and 'error' not in host and host['assertions'] == 67 and len(host['hashes']) == 4
check_hashes(host['hashes'], 'runtime-library-backup')
assert [c['name'] for c in host['cases']] == ['canonical-unicode-roundtrip', 'record-and-byte-boundaries', 'strict-schema-identity-note-and-integrity-rejection']
assert host['cases'][0]['records'] == 2
assert host['cases'][1] == {'name': 'record-and-byte-boundaries', 'records': 128, 'acceptedBytes': 1048576, 'overLimitBytes': 1048577}
assert host['cases'][2]['noEncryptionOrAuthenticityClaim'] is True
reports.append({'path': 'raw/host/host/report.json', 'sha256': sha((base / 'raw/host/host/report.json').read_bytes()), 'suite': 'host', 'status': 'passed', 'assertions': 67, 'behaviorAssertions': 63, 'sourceHashAssertions': 4, 'started': host['started'], 'finished': host['finished']})

for lane in ['chromium', 'firefox', 'webkit']:
    rel = 'raw/' + lane + '/backup/report.json'
    report = read(rel)
    assert report['status'] == 'passed' and 'error' not in report and report['assertions'] == 110 and len(report['hashes']) == 24
    check_hashes(report['hashes'], 'runtime-library-backup')
    assert len(report['engines']) == 1
    entry = report['engines'][0]
    assert entry['engine'] == lane and entry['status'] == 'passed' and entry['assertions'] == 86 and 'error' not in entry
    assert all(entry[k] == [] for k in ['pageErrors', 'consoleErrors', 'consoleWarnings', 'offOriginRequests', 'nonGetRequests'])
    assert entry['actualWorkerEvents'] == 0 and entry['disposableProfilesRemoved'] is True
    assert len(entry['launches']) == 3
    assert [v['phase'] for v in entry['launches']] == ['source-profile', 'new-destination-profile', 'reopen-destination']
    assert [v['freshProfile'] for v in entry['launches']] == [True, True, False]
    assert [v['at'] for v in entry['launches']] == sorted(v['at'] for v in entry['launches'])
    cases = {v['name']: v for v in entry['cases']}
    assert len(cases) == len(entry['cases']) == 9
    export = cases['actual-download-readonly-export']
    raw = (base / 'raw' / lane / 'backup' / (lane + '-actual-export.json')).read_bytes()
    data = json.loads(raw)
    assert len(raw) == export['bytes'] and sha(raw) == export['fileSha256']
    assert set(data) == {'format', 'schema', 'rows', 'sha256'}
    assert native_canonical_sha(raw) == data['sha256'] == export['canonicalDataSha256']
    assert data['rows'] == sorted(export['original'], key=lambda row: row['instanceId'])
    assert len(data['rows']) == 2 and export['native']['workers'] == []
    assert not [t for t in export['native']['transactions'] if t['phase'] == 'export-readonly' and t['mode'] == 'readwrite']
    assert cases['blank-profile-and-identical-restore']['rows'] == data['rows']
    conflict = cases['checksum-record-and-profile-conflicts']
    assert conflict['before'] == conflict['after']
    tx = conflict['conflictTransactions']
    assert len(tx) == 1 and tx[0]['abort'] and tx[0]['abortTrusted'] and not tx[0]['complete'] and tx[0]['adds'] == []
    lock = cases['native-second-page-lock-refusal']
    assert len(lock['observedHeld']) == 1 and lock['observedHeld'][0]['mode'] == 'exclusive'
    assert lock['observedHeld'][0]['name'] == lock['lockedName']
    abort = cases['native-abort-after-add-success']
    tx, a = abort['transaction'], abort['abort']
    assert abort['explicitNativeAbortFixture'] and a['invoked'] and a['afterActualAddSuccess'] and a['isTrusted']
    assert a['transaction'] == tx['number'] and a['store'] == 'instances'
    assert tx['mode'] == 'readwrite' and tx['stores'] == ['instances', 'profileData']
    assert tx['abort'] and tx['abortTrusted'] and not tx['complete']
    assert sum(bool(v['succeeded']) for v in tx['adds']) == 1 and tx['adds'][0]['successTrusted']
    assert len(abort['before']['instances']) == len(abort['before']['profileData']) == 2
    assert len(abort['afterRetry']['instances']) == len(abort['afterRetry']['profileData']) == 4
    overlap = cases['native-concurrent-overlapping-writers']
    assert len(overlap['rows']) == 6 and len({v['instanceId'] for v in overlap['rows']}) == 6
    assert sum(v['status'] == 'fulfilled' and v['value']['inserted'] == 2 for v in overlap['outcomes']) == 1
    assert all((v['status'] == 'fulfilled' and v['value']['inserted'] in [0, 2]) or (v['status'] == 'rejected' and v['error'] == 'profile-in-use') for v in overlap['outcomes'])
    lifecycle = cases['actual-navigation-back']
    trusted = [v for v in lifecycle['lifecycle'] if v['type'] == 'pageshow' and v['isTrusted']]
    assert trusted and lifecycle['bfcacheObserved'] == any(v['persisted'] for v in trusted)
    capacity = cases['native-atomic-capacity-two-writers']
    txs = capacity['nativeTransactions']
    assert sorted(v['status'] for v in capacity['outcomes']) == ['fulfilled', 'rejected']
    assert next(v for v in capacity['outcomes'] if v['status'] == 'rejected')['error'] == 'library-record-limit'
    assert next(v for v in capacity['outcomes'] if v['status'] == 'fulfilled')['value'] == {'inserted': 1, 'unchanged': 0, 'total': 128}
    assert len(txs) == 2 and len({v['connection'] for v in txs}) == 2
    assert sum(v['complete'] and v['completeTrusted'] for v in txs) == 1
    assert sum(v['abort'] and v['abortTrusted'] for v in txs) == 1
    assert next(v for v in txs if v['abort'])['adds'] == []
    assert capacity['finalStoreCounts'] == {'instances': 128, 'profileData': 128}
    assert len(capacity['finalRows']) == len({v['instanceId'] for v in capacity['finalRows']}) == len({v['profileId'] for v in capacity['finalRows']}) == 128
    reopened = cases['actual-process-reopen-inactive']
    assert reopened['rows'] == capacity['finalRows'] and reopened['packageState']['installedVersions'] == [] and reopened['native']['workers'] == []
    reports.append({'path': rel, 'sha256': sha((base / rel).read_bytes()), 'engine': lane, 'version': entry['launches'][0]['version'], 'suite': 'backup', 'status': 'passed', 'assertions': 110, 'behaviorAssertions': 86, 'sourceHashAssertions': 24, 'started': report['started'], 'finished': report['finished']})
    backup_witnesses.append({'engine': lane, 'cases': list(cases), 'actualProcessLaunches': 3, 'nativeWorkers': 0, 'actualDownloadBytes': len(raw), 'actualDownloadSha256': sha(raw), 'nativeAbortAfterTrustedAdd': True, 'twoStoresAtomicRollbackAndExplicitRetry': True, 'exclusiveOtherPageLockObserved': True, 'concurrentOverlapRows': 6, 'capacityActualConnections': 2, 'capacityTrustedComplete': 1, 'capacityTrustedAbort': 1, 'exactReopenedRows': 128, 'positiveBFCacheObserved': lifecycle['bfcacheObserved']})

    rel = 'raw/' + lane + '/viewport/report.json'
    report = read(rel)
    assert report['status'] == 'passed' and report['assertions'] == 315 and len(report['hashes']) == 25
    assert report['viewportLanguageCases'] == 8 and len(report['engines']) == 1
    check_hashes(report['hashes'], 'runtime-library-backup')
    prior = source_bytes('web/experiments/runtime-library-backup/evidence/browser-qualified-282-report.json')
    qualification = report['earlierFunctionalQualification']
    assert sha(prior) == qualification['rawSha256'] == '05aa9ba3f7f9bb241acd15d3cc3052067625c2d1243aff33afa340156224ab4f'
    assert qualification['repeatedHere'] is False and qualification['sourceInputsCompared'] == 24 and qualification['unchangedInputs'] == 23
    old_hashes = json.loads(prior)['hashes']
    assert [p for p, h in old_hashes.items() if report['hashes'][p] != h] == ['style.css']
    assert qualification['changedInputs'] == [{'path': 'style.css', 'before': old_hashes['style.css'], 'after': report['hashes']['style.css']}]
    entry = report['engines'][0]
    assert entry['engine'] == lane and entry['status'] == 'passed' and entry['assertions'] == 290
    assert entry['actualWorkerEvents'] == 0 and len(entry['cases']) == 8
    assert all(entry[k] == [] for k in ['pageErrors', 'consoleErrors', 'consoleWarnings', 'offOriginRequests', 'nonGetRequests'])
    expected_cases = {(language, width, height) for language in ['th', 'en'] for width, height in [(375, 812), (812, 375), (768, 1024), (1024, 768)]}
    assert {(c['language'], c['viewport']['width'], c['viewport']['height']) for c in entry['cases']} == expected_cases
    assert entry['setup']['records'] == 2 and entry['setup']['noRestoreClick'] is True
    chosen = entry['setup']['sourceFile']
    chosen_raw = (base / 'raw' / lane / 'viewport' / chosen['name']).read_bytes()
    assert len(chosen_raw) == chosen['bytes'] and native_canonical_sha(chosen_raw) == chosen['canonicalDataSha256']
    for case in entry['cases']:
        assert case['sameDocument'] and case['sameFileObject'] and case['selectedFilename'] == chosen['name']
        assert case['root']['scrollWidth'] <= case['root']['clientWidth'] and case['body']['scrollWidth'] <= case['body']['clientWidth']
        assert [c['name'] for c in case['controls']] == ['language', 'library', 'export', 'download', 'file', 'restore', 'refresh', 'limits']
        for control in case['controls']:
            assert control['width'] >= 44 and control['height'] >= 44 and control['visible'] and not control['disabled']
            assert 0 <= control['left'] <= control['right'] <= case['root']['clientWidth']
        assert chosen['canonicalDataSha256'] in case['review'] and chosen['canonicalDataSha256'] in case['exportDetail']
        assert case['downloadUrl'].startswith('blob:')
    assert len({c['downloadUrl'] for c in entry['cases']}) == 1
    reports.append({'path': rel, 'sha256': sha((base / rel).read_bytes()), 'engine': lane, 'version': entry['version'], 'suite': 'viewport', 'status': 'passed', 'assertions': 315, 'behaviorAssertions': 290, 'sourceHashAssertions': 25, 'started': report['started'], 'finished': report['finished']})
    viewport_witnesses.append({'engine': lane, 'languageViewportCases': 8, 'retainedNativeDocuments': 8, 'retainedNativeFiles': 8, 'actualSelectedFileBytes': len(chosen_raw), 'actualSelectedFileSha256': sha(chosen_raw), 'actualBlobDownloadUrlRetained': True, 'noRestoreClick': True, 'nativeWorkers': 0, 'minimumControlWidth': min(c['width'] for case in entry['cases'] for c in case['controls']), 'minimumControlHeight': min(c['height'] for case in entry['cases'] for c in case['controls'])})

library_reports, library_witnesses = verify_library(base, check_hashes, successful_command)
for r in library_reports:
    r['behaviorAssertions'] = r.pop('engineAssertions')
reports.extend(library_reports)
assert len(reports) == 10
assert sum(r['assertions'] for r in reports) == 2020
assert sum(r['behaviorAssertions'] for r in reports) == 1818
assert sum(r['sourceHashAssertions'] for r in reports) == 202
receipt = {'schema': 1, 'status': 'passed', 'scope': 'Read-only independent verification of original isolated GitHub CI evidence, not a test rerun or product integration.',
           'verifiedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'sourceCommit': source['sourceCommit'], 'sourceTree': tree,
           'reviewedLocalCommit': source['reviewedLocalCommit'], 'verifiedSourceRef': commit, 'headBranch': run['head_branch'], 'runId': run['id'], 'runUrl': run['html_url'], 'runAttempt': run['run_attempt'],
           'jobsPassed': 4, 'archives': sorted(archive_rows, key=lambda a: a['lane']), 'originalEntriesVerified': len(original_entries),
           'trackedProvenanceSourcePathsPerLane': len(tracked), 'trackedProvenanceHashChecks': len(tracked) * 4, 'remoteSelectedBlobsVerified': len(source['remoteSelectedBlobs']),
           'reports': reports, 'rawReportCount': len(reports), 'assertions': 2020, 'behaviorAssertions': 1818, 'sourceHashAssertions': 202,
           'backupWitnesses': backup_witnesses, 'retainedLibraryWitnesses': library_witnesses, 'viewportWitnesses': viewport_witnesses,
           'originalEntries': original_entries, 'testsRerun': False, 'productIntegrated': False, 'productionChanged': False,
           'limits': ['Linux browser engines and viewport tests are not physical iOS/iPadOS/Safari or touch hardware.',
                      'All native navigation-back cases observed fresh documents; positive BFCache behavior was not observed.',
                      'No OS reboot, browser eviction, disk failure, arbitrary crash, or online-game authentication/session proof.',
                      'Backups are bounded plaintext Wut-owned Library definitions and notes. SHA-256 is not encryption or authenticity.',
                      'No external game cookies, APK/runtime executable package, memory snapshot, or third-party game data backup.',
                      'This isolated prototype has not been merged into main or the current PWA release. Independent duration gates remain separate.']}
(Path('/workspace/shared/wut-library-backup-root-ci-review') / 'root-native-witness-verification.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'status': receipt['status'], 'jobs': 4, 'rawReports': 10, 'originalEntries': 66, 'assertions': 2020, 'behaviorAssertions': 1818, 'sourceHashAssertions': 202, 'receiptSha256': sha((Path('/workspace/shared/wut-library-backup-root-ci-review') / 'root-native-witness-verification.json').read_bytes())}))
