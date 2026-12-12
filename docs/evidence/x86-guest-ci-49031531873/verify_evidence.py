#!/usr/bin/env python3
"""Read-only verification of downloaded CI evidence; does not rerun a browser."""
import argparse, hashlib, json, pathlib, re, stat, subprocess, zipfile
from datetime import datetime, timezone

ap = argparse.ArgumentParser()
ap.add_argument('--root', type=pathlib.Path, default=pathlib.Path(__file__).parent)
ap.add_argument('--stage', type=pathlib.Path, default=pathlib.Path('/workspace/shared/wut-x86-final-5e0ec5d'))
ap.add_argument('--repo', type=pathlib.Path, default=pathlib.Path('/workspace/scratch/42faeb953c7a/Wut-Browser-sessions'))
a = ap.parse_args(); root = a.root
SOURCE = 'f62189434904305d92d0e55a0709af8d84ada97d'
LOCAL = '5e0ec5d7c915e539449914d722f608b995b4732f'
TREE = '8d1ac6cb60caccf1664007e590b09ed91e0aaea5'
MODULE = 'web/experiments/x86-guest/'
RUN = 49031531873
sha = lambda b: hashlib.sha256(b).hexdigest()
read = lambda p: json.loads(p.read_text())
git = lambda *args: subprocess.check_output(['git','-C',str(a.repo),*args])
stage = read(a.stage/'manifest.json'); publication = read(a.stage/'source-publication-verification.json')
assert stage['localCommit'] == LOCAL and stage['localTree'] == TREE
assert publication['sourceCommit'] == SOURCE and publication['sourceTree'] == TREE
assert git('rev-parse', LOCAL+'^{tree}').decode().strip() == TREE
source_bytes = {}
for f in stage['files']:
    b = (a.stage/'files'/f['path']).read_bytes()
    assert len(b) == f['bytes'] and sha(b) == f['sha256']
    assert hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest() == f['gitBlob']
    assert git('show', LOCAL+':'+f['path']) == b
    source_bytes[f['path']] = b
assert len(source_bytes) == 65
expected_module = {p:sha(b) for p,b in source_bytes.items() if p.startswith(MODULE)}
assert len(expected_module) == 64
module_tree = git('rev-parse', LOCAL+':'+MODULE.rstrip('/')).decode().strip()
run = read(root/'run-api.json'); jobs = read(root/'jobs-api.json')['jobs']; artifacts = read(root/'artifacts-api.json')['artifacts']
assert (run['id'],run['head_sha'],run['status'],run['conclusion']) == (RUN,SOURCE,'completed','success')
assert run['path'] == '.github/workflows/web-x86-guest.yml'
assert len(jobs) == len(artifacts) == 4
assert all(j['head_sha'] == SOURCE and j['status'] == 'completed' and j['conclusion'] == 'success' for j in jobs)
assert all(s['conclusion'] == 'success' for j in jobs for s in j['steps'])
def lines(p):
    rows = [line.split(None,1) for line in p.read_text().splitlines()]
    assert len({k for _,k in rows}) == len(rows)
    return {k:v for v,k in rows}
archives=[]; engines=[]; host=None; raw_entries=0
for item in artifacts:
    lane = item['name'].split('-')[2]; assert lane in ['host','chromium','firefox','webkit']
    assert item['name'] == f'wut-x86-{lane}-{SOURCE}'
    assert item['workflow_run']['head_sha'] == SOURCE and item['workflow_run']['id'] == RUN and not item['expired']
    archive = root/'archives'/(str(item['id'])+'.zip'); b = archive.read_bytes()
    assert len(b) == item['size_in_bytes'] and 'sha256:'+sha(b) == item['digest']
    folder = root/'raw'/lane; entries=[]
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        for e in z.infolist():
            assert not e.filename.startswith('/') and '..' not in pathlib.PurePosixPath(e.filename).parts
            assert not stat.S_ISLNK(e.external_attr >> 16)
            if e.is_dir(): continue
            data=z.read(e); assert (folder/e.filename).read_bytes() == data
            entries.append({'path':e.filename,'bytes':len(data),'sha256':sha(data)})
    raw_entries += len(entries)
    assert (folder/'source-sha.txt').read_text().strip() == SOURCE
    assert (folder/'module-tree-sha.txt').read_text().strip() == module_tree
    assert (folder/'node-version.txt').read_text().strip() == 'v24.24.0'
    assert lines(folder/'source-sha256.txt') == expected_module
    assert lines(folder/'workflow-sha256.txt') == {'.github/workflows/web-x86-guest.yml':sha(source_bytes['.github/workflows/web-x86-guest.yml'])}
    report_path = folder/('host' if lane == 'host' else 'browser')/'report.json'
    report=read(report_path); assert report['status'] == 'passed'
    for path,digest in report['hashes'].items(): assert sha(source_bytes[MODULE+path]) == digest
    if lane == 'host':
        assert report['assertions'] == 44 and len(report['hashes']) == 7
        host={'assertions':44,'sourceHashes':7,'reportSha256':sha(report_path.read_bytes()),'scope':report['scope']}
    else:
        assert lines(folder/'dependency-sha256.txt') == {p:sha(git('show',LOCAL+':'+p)) for p in ['web/package.json','web/package-lock.json']}
        assert len(report['engines']) == 1 and len(report['hashes']) == 21
        e=report['engines'][0]; assert e['engine'] == lane and e['status'] == 'passed'
        assert report['assertions'] == 83 and e['assertions'] == 62
        assert all(e[p] == [] for p in ['pageErrors','console','offOriginRequests','nonGetRequests'])
        workers=e['nativeWorkers']; assert len(workers) == 10 and all(w['terminateCalls'] == 1 for w in workers)
        assert all(m['trusted'] is True for w in workers for m in w['messages'])
        for w in workers:
            posted={v['id']:v for v in w['posted']}
            assert len(posted) == len(w['posted'])
            assert all(m['id'] in posted for m in w['messages'])
        first=workers[0]; second=workers[1]
        assert [v['command'] for v in first['posted']] == ['boot','input','input','pause','inspect','snapshot','resume','input','pause','restore','resume','input','pause']
        assert [v['counter'] for v in first['messages']] == [0,1,2,2,2,2,2,3,3,2,2,2,2]
        assert [v['counter'] for v in second['messages']] == [0,1,2,3,4,5,5,5]
        observed={v['phase']:v for v in e['observations']}
        two=observed['two-real-guests-and-native-restore']; guests=two['guests']
        assert len(guests) == 2 and len({g['id'] for g in guests}) == len({g['workerId'] for g in guests}) == 2
        assert [g['observation']['counter'] for g in guests] == [2,5]
        assert [g['state'] for g in guests] == ['PAUSED','RUNNING']
        for idx,g in enumerate(guests):
            o=g['observation']; assert o['instanceId'] == g['id'] and o['workerId'] == g['workerId']
            assert all(m['workerId'] == g['workerId'] for m in workers[idx]['messages'])
            assert o['backend'] == 'wasm' and o['wasmSha256'] == sha(source_bytes[MODULE+'vendor/v86.wasm'])
            assert o['romSha256'] == sha(source_bytes[MODULE+'owned-counter.rom'])
            assert o['guestMemoryConfiguredBytes'] == 8*1024*1024 and o['diskConfiguredBytes'] == 1024*1024
            assert o['networkRelayConfigured'] is False
        saved=guests[0]['snapshot']; assert 1000000 < saved['bytes'] <= 16*1024*1024 and saved['counter'] == 2
        snap=next(m for m in first['messages'] if m['snapshotBytes'] is not None)
        assert (snap['snapshotBytes'],snap['snapshotSha256'],snap['counter']) == (saved['bytes'],saved['sha256'],2)
        assert first['posted'][9]['snapshotBytes'] == saved['bytes']
        assert guests[0]['observation']['stdout'].endswith('COUNT=3\nCOUNT=2\n') and guests[1]['observation']['stdout'].endswith('COUNT=5\n')
        # The paused instruction count remains fixed through inspect/snapshot while sibling runs.
        assert len({first['messages'][i]['instructions'] for i in [2,3,4,5]}) == 1
        late=observed['late-native-snapshot-after-close']
        assert late['witness']['trusted'] and late['witness']['counter'] == 2 and late['witness']['bytes'] > 1000000
        assert late['result'] == {'status':'rejected','error':'guest-closed'} and late['after'] == []
        assert late['termination'] == 1 and late['publishesBeforeRelease'] == late['publishesAfterRelease']
        actual_late=next(m for m in workers[4]['messages'] if m['snapshotBytes'] is not None)
        assert (actual_late['snapshotBytes'],actual_late['snapshotSha256']) == (late['witness']['bytes'],late['witness']['sha256'])
        corrupt=observed['corrupt-owned-rom']['result']; assert corrupt['error'] == 'asset-integrity-rejected' and corrupt['observation'] is None
        assert len(workers[5]['messages']) == 1 and workers[5]['messages'][0]['type'] == 'error'
        deadline=observed['actual-15000ms-deadline']; assert deadline['hostElapsedMs'] >= 15000 and deadline['pageElapsedMs'] >= 15000
        assert deadline['result']['error'] == 'guest-operation-deadline' and deadline['result']['observation'] is None
        assert workers[6]['messages'] == [] and workers[8]['messages'] == []
        assert [m['counter'] for m in workers[9]['messages']] == [0,0]
        assert all(h['method'] == 'GET' and h['path'].startswith('/experiments/x86-guest/') and h['status'] == 200 for h in e['http'])
        assert e['layout']['scrollWidth'] <= e['layout']['width'] and min(e['layout']['heights']) >= 44
        engines.append({'engine':lane,'version':e['version'],'assertions':report['assertions'],'behaviorAssertions':e['assertions'],'sourceHashAssertions':21,'reportSha256':sha(report_path.read_bytes()),'nativeTopLevelWorkers':10,'terminationCalls':10,'twoGuestCountersAfterRestore':[2,5],'snapshotBytes':saved['bytes'],'snapshotSha256':saved['sha256'],'lateSnapshotRejected':True,'corruptROMRejected':True,'hostDeadlineElapsedMs':deadline['hostElapsedMs'],'browserDeadlineElapsedMs':deadline['pageElapsedMs'],'deadlineQualification':'End-to-end real monotonic observation includes native click/transport/scheduler time; not exact internal timer latency.','httpRequests':len(e['http']),'pageErrors':0,'consoleEntries':0,'offOriginRequests':0,'nonGetRequests':0})
    archives.append({'id':item['id'],'lane':lane,'bytes':len(b),'sha256':sha(b),'entries':entries})
assert {e['engine'] for e in engines} == {'chromium','firefox','webkit'} and host and raw_entries == 32
receipt={'schema':1,'status':'passed-isolated-prototype-ci','verifiedAt':datetime.now(timezone.utc).isoformat(),'sourceCommit':SOURCE,'sourceTree':TREE,'sourceModuleTree':module_tree,'reviewedLocalEquivalent':LOCAL,'workflowRunId':RUN,'workflowRunURL':run['html_url'],'jobsPassed':4,'originalArchives':4,'originalArchiveEntries':raw_entries,'rawReports':4,'moduleSourceHashesPerArchive':64,'host':host,'engines':sorted(engines,key=lambda e:e['engine']),'reportedAssertionTotal':293,'browserReportedAssertions':249,'browserBehaviorAssertions':186,'repeatedBrowserSourceHashAssertions':63,'hostAssertions':44,'archives':archives,'publicationReceiptSha256':sha((a.stage/'source-publication-verification.json').read_bytes()),'reviewedStageManifestSha256':sha((a.stage/'manifest.json').read_bytes()),'scope':'Pinned unmodified CPU runs original 228-byte 16-bit Wut counter only. Two simultaneous native guest Workers, real UART/RAM, pause, same-guest snapshot/restore and bounded failure cleanup. Ten top-level guest Workers per engine across scenarios; nested upstream timer Workers are not counted. 8 MiB is configured guest RAM, not actual process RAM.','notTested':['Fallback CPU execution (host compile only)','External OS, game, APK or Roblox','Physical Safari/iPhone/iPad or installed PWA','Offline behavior or durable guest snapshots','OS process RAM and performance benchmark'],'productionOrMainMutation':False}
(root/'independent-ci-verification.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps({k:receipt[k] for k in ['status','sourceCommit','jobsPassed','originalArchives','originalArchiveEntries','rawReports','reportedAssertionTotal','browserBehaviorAssertions','repeatedBrowserSourceHashAssertions','hostAssertions']},indent=2))
