import datetime, hashlib, json, pathlib, stat, subprocess, zipfile

ROOT = pathlib.Path('/workspace/shared/wut-lab-ci-2b28ce0')
WORK = pathlib.Path('/workspace/scratch/42faeb953c7a/Wut-Browser-web-lab-integration')
PREVIEW = pathlib.Path('/workspace/shared/wut-web-lab-preview-aa3ae431')
HEAD = '2b28ce045a6a85a29325d275f4d98153822df307'
TREE = '7b4393f2c8615103dc7f62f4182b8a76b7f9b5f3'
SHELL = 'f1a18ac265fb3e88b4ef7626'
def sha(b): return hashlib.sha256(b).hexdigest()
def read(p): return json.loads(p.read_text())
def verify_file(p, item):
    assert p.is_file() and not p.is_symlink(), str(p)
    b = p.read_bytes()
    assert len(b) == item['bytes'] and sha(b) == item['sha256'], str(p)
def safe_name(n):
    p=pathlib.PurePosixPath(n)
    assert not p.is_absolute() and '..' not in p.parts and '\\' not in n, n
def inventory(p):
    return sorted([{'path':str(f.relative_to(p)), 'bytes':f.stat().st_size,'sha256':sha(f.read_bytes())} for f in p.rglob('*') if f.is_file()],key=lambda x:x['path'])
def canonical(items):
    assert len(items)==len({i['path'] for i in items})
    return sorted(items,key=lambda x:x['path'])

assert subprocess.check_output(['git','rev-parse','HEAD^{tree}'],cwd=WORK,text=True).strip()==TREE
assert not subprocess.check_output(['git','diff','--name-only','HEAD'],cwd=WORK,text=True).strip()
api=read(ROOT/'root-api-artifacts.json'); w=read(ROOT/'web/all-artifacts-verified.json'); p=read(ROOT/'prototype/independent-ci-verification.json')
assert w['head']==p['source']['sourceCommit']==HEAD
assert w['status']==p['status']=='passed' and w['jobsPassed']+p['jobsPassed']==9
assert p['source']['sourceTree']==TREE and w['build']==SHELL
archives=[]; entry_count=0
for lane, receipt in [('web',w),('prototype',p)]:
    items={a['id']:a for a in api[lane]['artifacts']}
    for a in receipt['artifacts']:
        actual=items[a['id']]
        zpath=ROOT/lane/'archives'/((str(a['id']) if lane=='web' else a['name'])+'.zip')
        b=zpath.read_bytes()
        assert len(b)==actual['size_in_bytes'] and 'sha256:'+sha(b)==actual['digest'],str(zpath)
        raw=ROOT/lane/'raw'/(str(a['id']) if lane=='web' else a['lane'])
        with zipfile.ZipFile(zpath) as z:
            assert z.testzip() is None
            names=z.namelist(); assert len(names)==len(set(names))
            for info in z.infolist():
                safe_name(info.filename)
                assert not stat.S_ISLNK(info.external_attr>>16)
                if not info.is_dir():
                    data=z.read(info)
                    assert (raw/info.filename).read_bytes()==data,info.filename
                    entry_count+=1
        archives.append({'id':a['id'],'bytes':len(b),'sha256':sha(b),'crcAndExtractedBytesVerified':True})
    for item in receipt['originalArtifactEntries']: verify_file(ROOT/lane/item['path'],item)
reports=[]; matched_sources=0
for a in w['artifacts']:
    for rep in a['reports']:
        rp=ROOT/'web/raw'/str(a['id'])/rep['path']; raw=read(rp)
        assert sha(rp.read_bytes())==rep['sha256'] and raw['status']=='passed'
        for rel, expected in rep.get('sourceHashesIndependentlyMatched',{}).items():
            assert sha((WORK/'web'/rel).read_bytes())==expected,rel
            matched_sources+=1
        reports.append({'path':str(rp.relative_to(ROOT)),'sha256':rep['sha256'],'status':raw['status']})
for rep in p['rawBrowserReports']:
    rp=ROOT/'prototype'/rep['path']; raw=read(rp)
    assert sha(rp.read_bytes())==rep['sha256'] and raw['status']=='passed'
    assert raw['assertions']==rep['assertions']
    reports.append({'path':str(rp.relative_to(ROOT)),'sha256':rep['sha256'],'status':raw['status']})
assert len(reports)==52
preview=read(PREVIEW/'preview-live-report.json')
assert preview['status']=='passed' and preview['assertions']==303 and preview['suppliedDeploymentHead']==HEAD
assert preview['shell']==SHELL and preview['closure']=='62e7a3003097312cd1a949e0'
assert preview['tls']['ignoreHTTPSErrors'] is False
assert sha((PREVIEW/'run.mjs').read_bytes())==preview['source']['harnessSha256']
assert sha((WORK/'web/tests/local-runtime-support.mjs').read_bytes())==preview['source']['localSupportSha256']
dist=inventory(WORK/'web/dist'); assert len(dist)==54 and dist==canonical(preview['distribution'])
assert inventory(ROOT/'web/raw/16639258220/dist')==dist
expected_http={i['path']:i for i in dist if i['path']!='_headers'}
assert len(preview['http'])==len(expected_http)==53
for item in preview['http']:
    assert item['status']==200
    expected=expected_http.pop(item['file'])
    assert (item['bytes'],item['sha256'])==(expected['bytes'],expected['sha256'])
assert not expected_http
assert len(preview['headerChecks'])==7
for h in preview['headerChecks']:
    if 'expected' in h: assert h['expected']==h['actual'],h
    else: assert h['expectedToken'] in [x.strip().lower() for x in h['actual'].split(',')],h
for e in preview['engines']:
    assert e['status']=='passed' and e['assertions']==60 and len(e['launches'])==2
    assert not e['pageErrors'] and not e['offOriginRequests'] and not e['blockedRequests']
    assert all(c['type']!='error' for c in e['console'])
    assert e['firstNavigationSecurity']['protocol']=='TLS 1.3'
    assert e['expectedUserFailure']['job']['error']=='active-package-changed'
    assert e['expectedUserFailure']['job']['worker'] is None
    for key in ['launcherDocument','labDocument','orbitDocument','nativeOrbitWorker','drafts']: assert e['retention'][key] is True
    assert e['durableRows']==e['reopened']['durableRows'] and len(e['durableRows'])==2
    assert e['reopened']['dedicatedWorkers']==[] and e['disposableProfilesRemoved'] is True
    assert len(e['workers']['hello'])==2 and len(e['workers']['orbit'])==1
    assert e['workers']['orbit'][0]['terminateCalls']==0
    for worker in e['workers']['hello']:
        assert worker['terminateCalls']==1 and all(m['trusted'] for m in worker['messages'])
        assert any(m['type']=='result' and m['status']=='completed' for m in worker['messages'])
    for r in e['receipts']:
        result=r['job']['result']; assert result['status']=='completed' and result['exitCode']==0
        assert result['stdout'] in ['Wut owned WASI program\n','Wut owned WASI program v2\n']
        assert result['filesystem'] is False and result['network'] is False
baseline=pathlib.Path('/workspace/shared/wut-web-publication-0.2.0/downloads/wut-web-0.2.0-static.zip')
assert sha(baseline.read_bytes())=='79457148b6c543ffdc182a4519be392e774f48d6d8a39aba41cad060f323bb75'
with zipfile.ZipFile(baseline) as z:
    released=sorted([{'path':i.filename,'bytes':i.file_size,'sha256':sha(z.read(i))} for i in z.infolist() if not i.is_dir()],key=lambda x:x['path'])
lab_witnesses=[]
for a in w['artifacts']:
    for rep in a['reports']:
        if '/local-runtime-lab-' not in rep['path'] and '/local-runtime-upgrade-' not in rep['path']: continue
        raw=read(ROOT/'web/raw'/str(a['id'])/rep['path']); assert canonical(raw['candidate']['files'])==dist
        for rel, expected in raw['sources'].items(): assert sha((WORK/'web'/rel).read_bytes())==expected
        e=raw['engines'][0]; assert e['status']=='passed' and e['ownedProfileRemoved']
        if '/local-runtime-lab-' in rep['path']:
            f=e['initialLoadRetry']; assert f['status']=='passed'
            assert [i['status'] for i in f['originResponses']]==[503,200]
            assert f['workerBefore']==f['workerAfter'] and f['workerAfter'][0]['terminateCalls']==0
            assert e['offline']['hostOffline'] and e['offline']['fromServiceWorker']
        else:
            assert canonical(raw['baseline']['files'])==released and len(released)==38
            cold=e['coldStorage']; assert cold['cookie'] is None and cold['sessionStorage'] is None
            assert cold['localStorage']==cold['indexedDB']==cold['cacheStorage'] and cold['localStorage'].startswith('owned-lab-upgrade-')
        lab_witnesses.append({'path':rep['path'],'assertions':raw['assertions'],'status':raw['status']})
assert len(lab_witnesses)==6
handoff=read(ROOT/'handoff.json'); manifest=read(ROOT/'MANIFEST.json')
archive=pathlib.Path(handoff['archive']['path']); verify_file(archive,handoff['archive'])
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None and len(z.namelist())==203
    assert set(z.namelist())=={i['path'] for i in manifest['files']}|{'MANIFEST.json'}
    assert z.read('MANIFEST.json')==(ROOT/'MANIFEST.json').read_bytes()
    for item in manifest['files']:
        safe_name(item['path']); b=z.read(item['path']); assert len(b)==item['bytes'] and sha(b)==item['sha256']
result={'schema':1,'status':'passed','reviewedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source':HEAD,'tree':TREE,'build':SHELL,'archives':archives,'originalArchiveEntriesByteCompared':entry_count,'rawReportsRechecked':reports,'sourceHashComparisons':matched_sources,'distributionFiles':len(dist),'liveHttpsFiles':53,'headers':7,'previewReportedAssertions':303,'labAndReleasedUpgradeWitnesses':lab_witnesses,'compactBundleEntries':203,'compactBundleSha256':handoff['archive']['sha256'],'verificationOnly':True,'testsRerun':False,'allowNextStep':'Create PR from exact reviewed branch, verify PR CI and mergeability before main; main CI and Production binding remain separate gates.','limitations':['Preview is two desktop automation engines, not physical iOS, Safari or authenticated game compatibility.','Assertion totals include repeated per-shard source checks.','Prior negative-control native errors remain in original reports.','60/120-minute runs qualify released b8 when complete, not this f1 build.','Original owned Hello programs only; not arbitrary WASI/APK/Roblox execution.']}
result['reviewHarnessCorrection']='Independent verifier setup corrections: canonicalize JS/Python inventory sorting while rejecting duplicate paths (all 54 byte identities already matched); read the two Cache-Control expectedToken fields distinctly from five exact-value security headers. No product source, original evidence, or acceptance condition changed.'
(ROOT/'ROOT_REVIEW.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in result.items() if k not in ['archives','rawReportsRechecked','labAndReleasedUpgradeWitnesses']},ensure_ascii=False,indent=2))
print('ROOT_REVIEW_SHA256',sha((ROOT/'ROOT_REVIEW.json').read_bytes()))
