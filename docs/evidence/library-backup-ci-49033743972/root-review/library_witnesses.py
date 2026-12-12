"""Verify original Library CI report witnesses without running browser code."""
import hashlib
import json


def verify_library(base, check_hashes, successful_command):
    reports, witnesses = [], []
    for lane in ['chromium', 'firefox', 'webkit']:
        rel = 'raw/' + lane + '/library/report.json'
        data = (base / rel).read_bytes()
        report = json.loads(data)
        assert report['status'] == 'passed' and 'error' not in report
        assert report['assertions'] == 226 and len(report['hashes']) == 17
        check_hashes(report['hashes'], 'runtime-library')
        assert len(report['engines']) == 1
        entry = report['engines'][0]
        assert entry['engine'] == lane and entry['status'] == 'passed' and 'error' not in entry
        assert entry['assertions'] == 209 and entry['actualWorkerEvents'] > 0
        assert entry['errors'] == entry['offOriginRequests'] == entry['nonGetRequests'] == []
        assert len(entry['launches']) == 2 and len({v['id'] for v in entry['launches']}) == 2
        assert entry['launches'][0]['reusedProfile'] is False and entry['launches'][1]['reusedProfile'] is True
        assert entry['launches'][0]['at'] < entry['launches'][1]['at']
        assert len(entry['uiRuns']) == 3
        # Later UI target is selected by sorted saved instance ID, not creation order.
        # Bind each receipt to the original saved definition; waves prove distinct profiles.
        definitions = {row['instanceId']: row for wave in entry['waves'] for row in wave['definitions']}
        for item in entry['uiRuns']:
            assert item['instanceId'] in definitions
            assert item['profileId'] == definitions[item['instanceId']]['profileId']
        assert len({item['jobId'] for item in entry['uiRuns']}) == 3
        assert entry['uiRuns'][1]['instanceId'] == entry['uiRuns'][2]['instanceId']
        for item in entry['uiRuns']:
            assert item['state'] == 'INACTIVE' and item['lockHeld'] is False
            successful_command(item['job']['result'])
        assert [v['count'] for v in entry['waves']] == [2, 4, 8]
        for wave in entry['waves']:
            count = wave['count']
            assert len(wave['definitions']) == len(wave['admissions']) == len(wave['runtime']['entries']) == count
            assert len({v['instanceId'] for v in wave['definitions']}) == count
            assert len({v['profileId'] for v in wave['definitions']}) == count
            assert wave['runtime']['locksSupported'] is True
            for item in wave['runtime']['entries']:
                assert item['state'] == 'INACTIVE' and item['lockHeld'] is False
                assert item['job']['state'] == 'STOPPED'
                successful_command(item['job']['result'])
        names = ['native-idb-cas', 'active-version-fail-closed', 'unsupported-persisted-runtime',
                 'real-two-page-profile-lock-and-scoped-delete', 'api-unavailable-policy',
                 'closed-runner-late-actual-read', 'actual-subscriber-reentrancy-close-at-lock',
                 'actual-subscriber-reentrancy-close-during-real-create', 'actual-subscriber-reentrancy-close-at-queued']
        assert [v['name'] for v in entry['cases']] == names
        cases = {v['name']: v for v in entry['cases']}
        cas = cases['native-idb-cas']
        assert cas['stale'] == 'instance-state-conflict' and cas['winner'] == cas['afterStale']
        assert sorted(v['status'] for v in cas['concurrentOutcomes']) == ['fulfilled', 'rejected']
        loser = next(v for v in cas['concurrentOutcomes'] if v['status'] == 'rejected')
        assert loser['error'] == 'instance-state-conflict'
        assert cas['afterConcurrent']['revision'] == cas['concurrentBefore']['revision'] + 1
        assert len(cas['transactions']) == 4 and len({v['connectionId'] for v in cas['transactions']}) == 2
        assert sum(v['abort'] for v in cas['transactions']) == 2
        assert sum(v['complete'] for v in cas['transactions']) == 2
        assert all(v['put'] == [] for v in cas['transactions'] if v['abort'])
        assert cases['unsupported-persisted-runtime']['explicitOwnedMetadataCorruptionFixture'] is True
        assert cases['unsupported-persisted-runtime']['error'] == 'invalid-or-unsupported-instance'
        assert cases['unsupported-persisted-runtime']['before'] == cases['unsupported-persisted-runtime']['after']
        deletion = cases['real-two-page-profile-lock-and-scoped-delete']
        assert len(deletion['actualLock']['held']) == 1 and deletion['actualLock']['pending'] == []
        assert deletion['actualLock']['held'][0]['mode'] == 'exclusive'
        assert deletion['actualLock']['held'][0]['name'] == deletion['actualLock']['name']
        assert deletion['closed']['state'] == 'INACTIVE' and deletion['closed']['lockHeld'] is False
        assert deletion['terminated']['terminateCalls'] == 1
        assert len(deletion['before']) == 8 and len(deletion['after']) == 7
        after_ids = {v['instanceId'] for v in deletion['after']}
        preserved = [v for v in deletion['before'] if v['instanceId'] in after_ids]
        assert preserved == deletion['after']
        assert deletion['packagePreserved']['installedVersions'] == ['1.0.0', '2.0.0']
        assert deletion['packagePreserved']['hash'] == 'b8917cf5b9f2cc6895fb36d65036e965f8677fc4aa5ff6bc0cb00eb018326263'
        unavailable = cases['api-unavailable-policy']
        assert unavailable['capabilitySuppressedByFixture'] is True and unavailable['physicalUnsupportedBrowserClaim'] is False
        late = cases['closed-runner-late-actual-read']
        assert late['result'] == {'error': 'library-runner-closed'} and late['atClose'] == late['after']
        assert late['snapshot']['entries'] == [] and late['snapshot']['events'] == []
        for name in names[6:]:
            item = cases[name]
            assert item['actualCoordinatorCreateObservationOnly'] is True and item['triggered'] is True
            assert item['beforeSaved'] == item['saved'] and item['held'] == []
            assert item['result'].get('error') is not None
        before = entry['beforeProcessClose']
        after = entry['afterProcessReopen']
        assert len(before['definitions']) == len(after['definitions']) == len(after['restored']) == 7
        assert before['definitions'] == after['definitions']
        assert all(json.loads(row) == {'state': 'INACTIVE', 'jobId': None, 'worker': None} for row in after['restored'])
        assert before['unfinished']['state'] == 'ACTIVE' and before['unfinished']['lockHeld'] is True
        assert len(before['lock']['held']) == 1
        assert len(before['native']['workers']) == 18 and len(after['native']['workers']) == 1
        workers = before['native']['workers'] + after['native']['workers']
        assert len({v['name'] for v in workers}) == 19
        assert sum(v['terminateCalls'] for v in workers) == 18
        completed = [message for worker in workers for message in worker['messages'] if message['type'] == 'result']
        assert len(completed) == 17
        assert after['runtime']['state'] == 'INACTIVE' and after['runtime']['lockHeld'] is False
        successful_command(after['runtime']['job']['result'])
        assert after['runtime']['jobId'] != before['unfinished']['jobId']
        for kind in ['jobs', 'workers']:
            assert len(entry['seenActualIdentities'][kind]) == len(set(entry['seenActualIdentities'][kind])) == 17
        reports.append({'path': rel, 'sha256': hashlib.sha256(data).hexdigest(), 'engine': lane,
                        'version': entry['launches'][0]['version'], 'suite': 'library', 'status': 'passed',
                        'assertions': 226, 'engineAssertions': 209, 'sourceHashAssertions': 17,
                        'started': report['started'], 'finished': report['finished']})
        witnesses.append({'engine': lane, 'cases': names, 'waveSizes': [2, 4, 8], 'actualNativeWorkers': 19,
                          'completedWorkerResults': 17, 'explicitTerminateCalls': 18,
                          'remainingWorkerEndedWithBrowserProcess': 1, 'exactReopenedRows': 7,
                          'inactiveRowsBeforeExplicitNewRun': 7, 'separateBrowserLaunches': 2,
                          'actualCasAborts': 2, 'actualExclusiveProfileLockObserved': True,
                          'scopedDeletionPreservedSevenOtherRows': True, 'packageDataPreserved': True,
                          'playwrightWorkerEventsAsObserved': entry['actualWorkerEvents'],
                          'syntheticCapabilityAndCorruptionFixtureLabelsPreserved': True})
    return reports, witnesses
