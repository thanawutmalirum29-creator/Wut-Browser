#!/usr/bin/env python3
"""Verify native owned-fixture evidence; a protocol minute is never a duration pass."""
import hashlib
import json
import sys
from pathlib import Path

folder = Path(sys.argv[1])
minutes = int(sys.argv[2])
run_id = sys.argv[3]
assert minutes in (1, 30, 60, 120)
report = json.loads((folder / 'status.json').read_text())
summary = json.loads((folder.parent / 'android-tests.json').read_text())
assert summary == dict(tests=1, passed=1, failed=0, skipped=0, runnerCompleted=True, incompleteTests=0), summary
assert report['schema'] == 1 and report['status'] == 'passed'
assert report['runId'] == run_id and report['requestedMinutes'] == minutes
assert report['durationQualification'] is (minutes != 1)
assert report['sdk'] == 37 and report['completedMinutes'] == minutes
assert report['checkpointFiles'] == minutes and report['timedWrites'] == minutes * 8
assert report['initialSelectionRequests'] == 400 and report['selectionRequests'] == 400 + minutes
assert report['elapsedMs'] >= minutes * 60_000
assert [row['count'] for row in report['populations']] == [1, 2, 4, 8]
profile_map = report['actualProfiles']
assert len(profile_map) == len(set(profile_map.values())) == 8
assert 'Default' not in profile_map.values()
documents = {}
sessions = {}
markers = {}
challenges = set()


def validate(value, marker, tab_id):
    assert all(value[key] == marker for key in ('cookie', 'local', 'indexed', 'cache', 'serviceWorker'))
    worker = value['worker']
    assert worker['registered'] and worker['controlling'] and worker['fetchHandled']
    assert worker['challenge'] == worker['replyChallenge']
    assert worker['challenge'] not in challenges
    challenges.add(worker['challenge'])
    assert worker['indexedMarker'] == worker['cacheMarker'] == marker
    assert worker['scope'] == 'https://appassets.androidplatform.net/test/profiles/'
    assert worker['scriptUrl'] == 'https://appassets.androidplatform.net/test/profiles/sw.js'
    if tab_id in documents:
        assert value['documentId'] == documents[tab_id] and value['session'] == sessions[tab_id]
    else:
        documents[tab_id] = value['documentId']
        sessions[tab_id] = value['session']


selection_requests = 0
actual_transitions = 0


def verify_selection(value, allowed_ids):
    global selection_requests, actual_transitions
    selection_requests += 1
    assert value['request'] == selection_requests
    assert value['requested'] == value['after'] and value['after'] in allowed_ids
    assert value['before'] in allowed_ids
    changed = value['before'] != value['after']
    assert value['transition'] is changed
    actual_transitions += int(changed)


for population in report['populations']:
    assert population['selectionRequests'] == 100 and len(population['selections']) == 100
    assert len(population['rows']) == population['count']
    assert len(population['tabIds']) == len(set(population['tabIds'])) == population['count']
    assert set(population['tabIds']).issubset(profile_map)
    transitions_before = actual_transitions
    for selection in population['selections']:
        verify_selection(selection, population['tabIds'])
    assert actual_transitions - transitions_before == population['actualTransitions']
    assert population['actualTransitions'] == 0 if population['count'] == 1 else population['actualTransitions'] >= 99
    assert all(item['requested'] == item['observed'] for item in population['panes'])
    for index, (tab_id, row) in enumerate(zip(population['tabIds'], population['rows'])):
        validate(row, f'owned-{run_id}-{index}-0', tab_id)

assert selection_requests == report['initialSelectionRequests']
assert actual_transitions == report['initialActualTransitions']

final_population = report['populations'][-1]
# JSON object key order is not part of the contract. Bind each actual Document
# through the exact marker stored in all five stores, not enumeration order.
initial_rows = {row['cookie']: row for row in final_population['rows']}
assert len(initial_rows) == 8
checkpoint_paths = sorted(folder.glob('checkpoint-*.json'))
assert [path.name for path in checkpoint_paths] == [f'checkpoint-{n:03d}.json' for n in range(1, minutes + 1)]
previous_elapsed = 0
files = []
for minute, path in enumerate(checkpoint_paths, 1):
    raw = path.read_bytes()
    value = json.loads(raw)
    assert value['minute'] == minute and value['elapsedMs'] >= minute * 60_000
    assert value['elapsedMs'] > previous_elapsed
    previous_elapsed = value['elapsedMs']
    assert value['foregroundPackage'] == 'dev.wut.browser' and value['screenOn'] is True
    verify_selection(value['selection'], profile_map)
    assert value['selectionRequests'] == selection_requests == 400 + minute
    assert value['actualTransitions'] == actual_transitions and len(value['rows']) == 8
    assert {row['tabId'] for row in value['rows']} == set(profile_map)
    assert 1 <= len(value['visibleTabs']) <= 4 and set(value['visibleTabs']).issubset(profile_map)
    for index, row in enumerate(value['rows']):
        tab_id = row['tabId']
        assert row['profileId'] == profile_map[tab_id]
        before_marker = f'owned-{run_id}-{index}-{minute - 1}'
        after_marker = f'owned-{run_id}-{index}-{minute}'
        if minute == 1:
            initial = initial_rows[before_marker]
            assert initial['documentId'] == documents[tab_id] and initial['session'] == sessions[tab_id]
        else:
            assert markers[tab_id] == before_marker
        validate(row['before'], before_marker, tab_id)
        validate(row['after'], after_marker, tab_id)
        heartbeat = row['before']['observedHeartbeat']
        assert isinstance(heartbeat['callbacks'], int) and heartbeat['callbacks'] >= 0
        assert heartbeat['lastPerformanceMs'] >= 0
        markers[tab_id] = after_marker
    assert value['appAndInstrumentationPssKb'] > 0 and value['appAndInstrumentationCpuMs'] >= 0
    files.append(dict(path=path.name, bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest()))
assert previous_elapsed == report['elapsedMs']
assert actual_transitions == report['actualTransitions']
assert len(set(documents.values())) == len(set(sessions.values())) == 8
result = dict(schema=1, status='passed', kind='duration' if minutes != 1 else 'protocol-only',
              requestedMinutes=minutes, actualElapsedMs=previous_elapsed, profiles=8,
              initialSelectionRequests=400, timedSelectionRequests=minutes,
              initialActualTransitions=report['initialActualTransitions'], actualTransitions=actual_transitions,
              acknowledgedTimedGenerations=minutes * 8,
              freshWorkerReadbackChallenges=len(challenges), checkpoints=files,
              reportSha256=hashlib.sha256((folder / 'status.json').read_bytes()).hexdigest(),
              limits='Owned emulator fixtures only. CPU/PSS includes app and instrumentation; no game, physical device, signed release binary, OS reboot or universal persistence guarantee.')
destination = folder.parent / 'verified-endurance.json'
with destination.open('x') as handle:
    handle.write(json.dumps(result, indent=2) + '\n')
print(json.dumps({key: value for key, value in result.items() if key != 'checkpoints'}))
