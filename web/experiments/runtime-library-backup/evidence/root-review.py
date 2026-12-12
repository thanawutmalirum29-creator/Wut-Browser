#!/usr/bin/env python3
"""Read actual local backup and regression evidence without rerunning tests."""
from pathlib import Path
import hashlib, json, datetime

repo=Path('/workspace/scratch/42faeb953c7a/Wut-Browser-web-library-backup')
module=repo/'web/experiments/runtime-library-backup'
evidence=module/'evidence'
out=Path('/workspace/shared/wut-library-backup-root-review')
out.mkdir(exist_ok=False)
sha=lambda b:hashlib.sha256(b).hexdigest()
read=lambda p:json.loads(p.read_text())
manifest=read(evidence/'manifest.json')
assert len(manifest['files'])==23
for f in manifest['files']:
    b=(evidence/f['path']).read_bytes()
    assert len(b)==f['bytes'] and sha(b)==f['sha256']

host=read(evidence/'host-67-report.json')
browser=read(evidence/'browser-qualified-282-report.json')
library=read(evidence/'library-regression-644-report.json')
failed=read(evidence/'first-browser-failed-254-report.json')
assert host['status']==browser['status']==library['status']=='passed'
assert (host['assertions'],browser['assertions'],library['assertions'])==(67,282,644)
assert (len(host['hashes']),len(browser['hashes']),len(library['hashes']))==(4,24,17)
assert failed['status']=='failed' and failed['assertions']==254
assert [(e['engine'],e['status']) for e in failed['engines']]==[('chromium','passed'),('firefox','passed'),('webkit','failed')]
assert failed['hashes']['main.mjs']=='b0912b20243559d15dc8d2fba538a63e4b5b024c244a402ea06789dee95680a5'
assert browser['hashes']['main.mjs']=='dec9481bcb8bfd4724d124ebc1571e7e724a74b4721b99dd3c5ed933027414fe'
assert sha((evidence/'historical-first-product-source/web/experiments/runtime-library-backup/main.mjs').read_bytes())==failed['hashes']['main.mjs']

css_delta=[]
for report,base in [(host,module),(browser,module),(library,repo/'web/experiments/runtime-library')]:
    for name,digest in report['hashes'].items():
        b=(base/name).resolve().read_bytes()
        if sha(b)!=digest:
            assert report is browser and name=='style.css'
            old=evidence/'historical-first-product-source/web/experiments/runtime-library-backup/style.css'
            assert sha(old.read_bytes())==digest
            added=b'a[data-i18n=library]{display:inline-flex;align-items:center;min-height:44px;max-width:100%;padding-block:9px}\n'
            assert b.count(added)==1 and b.replace(added,b'')==old.read_bytes()
            css_delta.append({'path':name,'qualifiedOriginal':digest,'current':sha(b),'scope':'One native Library-link touch-target CSS rule; separate viewport qualification pending, no behavioral source changed.'})
assert len(css_delta)==1

witnesses=[]
for entry in browser['engines']:
    engine=entry['engine'];assert engine in ['chromium','firefox','webkit'] and entry['status']=='passed' and entry['assertions']==86
    assert all(entry[k]==[] for k in ['pageErrors','consoleErrors','offOriginRequests','nonGetRequests'])
    assert entry['actualWorkerEvents']==0 and len(entry['launches'])==3
    assert [v['phase'] for v in entry['launches']]==['source-profile','new-destination-profile','reopen-destination']
    assert [v['freshProfile'] for v in entry['launches']]==[True,True,False]
    cases={v['name']:v for v in entry['cases']};assert len(cases)==9
    export=cases['actual-download-readonly-export'];raw=(evidence/(engine+'-actual-export.json')).read_bytes();data=json.loads(raw)
    assert len(raw)==export['bytes'] and sha(raw)==export['fileSha256']
    payload={k:data[k] for k in ['format','schema','rows']}
    canonical=json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()
    assert sha(canonical)==data['sha256']==export['canonicalDataSha256']
    assert data['rows']==sorted(export['original'],key=lambda row:row['instanceId'])
    assert export['native']['workers']==[]
    assert not [t for t in export['native']['transactions'] if t['phase']=='export-readonly' and t['mode']=='readwrite']
    assert cases['blank-profile-and-identical-restore']['rows']==data['rows']
    conflict=cases['checksum-record-and-profile-conflicts'];assert conflict['before']==conflict['after']
    tx=conflict['conflictTransactions'];assert len(tx)==1 and tx[0]['abort'] and tx[0]['abortTrusted'] and not tx[0]['complete'] and tx[0]['adds']==[]
    lock=cases['native-second-page-lock-refusal'];assert len(lock['observedHeld'])==1
    assert lock['observedHeld'][0]['mode']=='exclusive' and lock['observedHeld'][0]['name']==lock['lockedName']
    abort=cases['native-abort-after-add-success'];tx=abort['transaction'];a=abort['abort']
    assert abort['explicitNativeAbortFixture'] and a['invoked'] and a['afterActualAddSuccess'] and a['isTrusted']
    assert a['transaction']==tx['number'] and a['store']=='instances'
    assert tx['mode']=='readwrite' and tx['stores']==['instances','profileData'] and tx['abort'] and tx['abortTrusted'] and not tx['complete']
    assert sum(bool(v['succeeded']) for v in tx['adds'])==1 and tx['adds'][0]['successTrusted']
    assert len(abort['before']['instances'])==len(abort['before']['profileData'])==2
    assert len(abort['afterRetry']['instances'])==len(abort['afterRetry']['profileData'])==4
    overlap=cases['native-concurrent-overlapping-writers'];assert len(overlap['rows'])==6
    assert sum(v['status']=='fulfilled' and v['value']['inserted']==2 for v in overlap['outcomes'])==1
    lifecycle=cases['actual-navigation-back'];assert not lifecycle['bfcacheObserved']
    assert any(v['type']=='pageshow' and v['isTrusted'] and not v['persisted'] for v in lifecycle['lifecycle'])
    capacity=cases['native-atomic-capacity-two-writers'];txs=capacity['nativeTransactions']
    assert sorted(v['status'] for v in capacity['outcomes'])==['fulfilled','rejected']
    assert next(v for v in capacity['outcomes'] if v['status']=='rejected')['error']=='library-record-limit'
    assert next(v for v in capacity['outcomes'] if v['status']=='fulfilled')['value']=={'inserted':1,'unchanged':0,'total':128}
    assert len(txs)==2 and len({v['connection'] for v in txs})==2
    assert sum(v['complete'] and v['completeTrusted'] for v in txs)==1
    assert sum(v['abort'] and v['abortTrusted'] for v in txs)==1
    assert next(v for v in txs if v['abort'])['adds']==[]
    assert capacity['finalStoreCounts']=={'instances':128,'profileData':128}
    assert len(capacity['finalRows'])==len({v['instanceId'] for v in capacity['finalRows']})==len({v['profileId'] for v in capacity['finalRows']})==128
    reopened=cases['actual-process-reopen-inactive'];assert reopened['rows']==capacity['finalRows']
    assert reopened['packageState']['installedVersions']==[] and reopened['native']['workers']==[]
    witnesses.append({'engine':engine,'version':entry['launches'][0]['version'],'assertions':86,'realProcessLaunches':3,'nativeWorkers':0,'actualDownloadBytes':len(raw),'nativeAbortAfterFirstTrustedAdd':True,'nativeTwoPageProfileLock':True,'actualTwoConnectionCapacityComplete':1,'actualTwoConnectionCapacityAbort':1,'durableExactRows':128,'positiveBFCacheObserved':False})

regression=[]
for e in library['engines']:
    assert e['status']=='passed' and e['assertions']==209 and e['errors']==e['offOriginRequests']==e['nonGetRequests']==[]
    assert len(e['launches'])==2 and [w['count'] for w in e['waves']]==[2,4,8]
    for wave in e['waves']:
        assert len(wave['definitions'])==len({v['profileId'] for v in wave['definitions']})==wave['count']
        assert all(v['state']=='INACTIVE' and not v['lockHeld'] and v['job']['state']=='STOPPED' for v in wave['runtime']['entries'])
    cases={c['name']:c for c in e['cases']};cas=cases['native-idb-cas']
    assert cas['stale']=='instance-state-conflict' and cas['winner']==cas['afterStale']
    assert sum(v['abort'] for v in cas['transactions'])==sum(v['complete'] for v in cas['transactions'])==2
    delete=cases['real-two-page-profile-lock-and-scoped-delete'];assert len(delete['before'])==8 and len(delete['after'])==7
    ids={v['instanceId'] for v in delete['after']};assert [v for v in delete['before'] if v['instanceId'] in ids]==delete['after']
    before=e['beforeProcessClose'];after=e['afterProcessReopen'];assert before['definitions']==after['definitions'] and len(after['definitions'])==7
    assert all(json.loads(v)=={'state':'INACTIVE','jobId':None,'worker':None} for v in after['restored'])
    workers=before['native']['workers']+after['native']['workers'];assert len(workers)==19 and sum(v['terminateCalls'] for v in workers)==18
    assert len([m for w in workers for m in w['messages'] if m['type']=='result'])==17
    regression.append({'engine':e['engine'],'actualNativeWorkers':19,'explicitTerminations':18,'remainingWorkerEndedWithBrowserProcess':1,'actualCompletedResults':17,'waveSizes':[2,4,8],'unchangedReopenedDefinitions':7})

receipt={'schema':1,'status':'accepted-local-behavior-evidence-layout-gate-pending','reviewer':'root','recordedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'manifestSha256':sha((evidence/'manifest.json').read_bytes()),'manifestFilesVerified':23,'hostAssertions':67,'backupBrowserAssertions':282,'backupBehaviorAssertions':258,'backupSourceChecks':24,'libraryRegressionAssertions':644,'libraryBehaviorAssertions':627,'librarySourceChecks':17,'nativeBackupWitnesses':witnesses,'libraryRegressionWitnesses':regression,'originalFailed254Preserved':True,'currentCssDelta':css_delta,'desktopScreenshotReviewed':'chromium-backup-ui.png; readable controls and clear plaintext/privacy/import scope at1100x900; not a mobile or physical-device result','sourceReview':'Runtime peer reviews and root full store/codec/UI review accepted; source failure and narrow pageshow repair retained.','testsRerun':False,'remoteCIQualified':False,'productIntegration':False,'limits':['Positive BFCache not observed','Physical Safari/iOS/iPadOS not tested','No OS reboot, eviction, disk failure or arbitrary crash proof','No external credentials/cookies, executable packages or live game heap backup','Plaintext checksum is not encryption or authentication','Final mobile viewport and isolated GitHub CI gates pending']}
(out/'ROOT_REVIEW.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps({'path':str(out/'ROOT_REVIEW.json'),'sha256':sha((out/'ROOT_REVIEW.json').read_bytes()),'status':receipt['status']},indent=2))
