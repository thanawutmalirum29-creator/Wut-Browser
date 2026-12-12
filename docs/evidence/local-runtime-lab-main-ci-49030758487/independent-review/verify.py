"""Read-only independent binding of frozen main CI evidence to fresh GitHub GETs.

No application/browser execution, network calls, archive extraction, or git writes.
"""
from pathlib import Path, PurePosixPath
import hashlib, json, math, posixpath, stat, subprocess, zipfile
from datetime import datetime, timezone

OUT = Path(__file__).resolve().parent
ROOT = Path('/workspace/shared/wut-lab-main-ci-f99739f')
ARCHIVE = Path('/workspace/shared/wut-lab-main-f99739f-evidence.zip')
REPO = Path('/workspace/scratch/42faeb953c7a/Wut-Browser-web-coordinator-timer-witness')
LOCAL = 'c00fc82d81f0ceae2e9c7480c382842140658c12'
HEAD = 'f99739f58ff2beb8272486852b834b27b738c433'
TREE = 'ad86d1f734474c0168540b5939c17418b5f12b12'
BUILD = 'f1a18ac265fb3e88b4ef7626'
TIMER_SHA = '398c8b9635725f44ff6058a4a403a48058267eb22f8c9bcf73644bd9c0e075ca'

def sha(b): return hashlib.sha256(b).hexdigest()
def read(p): return json.loads(p.read_text())
def require(value, message):
    if not value: raise AssertionError(message)
def exact_bytes(b, entry, label):
    require(len(b) == entry['bytes'] and sha(b) == entry['sha256'], label)
def safe_name(name):
    p = PurePosixPath(name)
    require(name and '\\' not in name and '\x00' not in name and ':' not in name, f'unsafe name: {name}')
    require(not p.is_absolute() and '..' not in p.parts and '.' not in p.parts, f'unsafe traversal: {name}')
def safe_zip(z):
    infos = z.infolist()
    require(len({i.filename for i in infos}) == len(infos), 'duplicate ZIP members')
    for i in infos:
        safe_name(i.filename)
        require(not stat.S_ISLNK(i.external_attr >> 16) and not i.flag_bits & 1, 'link or encrypted member')
    require(z.testzip() is None, 'ZIP CRC failure')
    return [i for i in infos if not i.is_dir()]
def git(spec): return subprocess.check_output(['git', '-C', str(REPO), 'show', spec])
source_cache = {}
def source(path):
    path = posixpath.normpath(path)
    require(path.startswith('web/') and not path.startswith('web/../'), f'out-of-web source: {path}')
    if path not in source_cache: source_cache[path] = git(f'{LOCAL}:{path}')
    return source_cache[path]

commit = read(OUT/'source-api/commit.json')
require(commit['sha'] == HEAD and commit['tree']['sha'] == TREE, 'fresh commit identity')
require(subprocess.check_output(['git','-C',str(REPO),'rev-parse',LOCAL+'^{tree}']).decode().strip() == TREE, 'local exact source tree')

manifest = read(ROOT/'MANIFEST.json')
require(sha(ARCHIVE.read_bytes()) == '73758296ce2e54eec6e7a5a0e0f837c002ba2679f55cf1465cdf51ba16f18651', 'frozen compact archive digest')
with zipfile.ZipFile(ARCHIVE) as z:
    members = safe_zip(z)
    entries = {e['path']:e for e in manifest['files']}
    require(len(entries) == manifest['fileCount'] == 214, 'manifest file count')
    require({i.filename for i in members} == set(entries)|{'MANIFEST.json'}, 'manifest/ZIP exact member set')
    require(z.read('MANIFEST.json') == (ROOT/'MANIFEST.json').read_bytes(), 'manifest itself exact')
    for name, e in entries.items():
        exact_bytes(z.read(name),e,'compact member '+name)
        exact_bytes((ROOT/name).read_bytes(),e,'unpacked compact member '+name)
    require(sum(e['bytes'] for e in entries.values()) == manifest['totalBytes'] == 10085224, 'manifest byte sum')
require(manifest['sourceHead'] == HEAD, 'manifest head')

web = read(ROOT/'web/all-artifacts-verified.json')
proto = read(ROOT/'prototype/independent-ci-verification.json')
artifacts = []
jobs = []
raw_reports = []
inventory_total = 0

for lane, run_id, expected_jobs, receipt in [('web',49030758487,5,web),('prototype',49030758401,4,proto)]:
    api = OUT/'source-api'
    run = read(api/(lane+'-run.json'))
    js = read(api/(lane+'-jobs.json'))
    ats = read(api/(lane+'-artifacts.json'))
    require(run['id'] == run_id and run['head_sha'] == HEAD and run['status'] == 'completed' and run['conclusion'] == 'success', 'fresh run '+lane)
    require(js['total_count'] == len(js['jobs']) == expected_jobs, 'job count '+lane)
    for j in js['jobs']:
        require(j['run_id'] == run_id and j['head_sha'] == HEAD and j['status'] == 'completed' and j['conclusion'] == 'success', 'fresh job '+str(j['id']))
        jobs.append({k:j[k] for k in ['id','name','head_sha','conclusion']})
    require(ats['total_count'] == len(ats['artifacts']) == expected_jobs, 'artifact count '+lane)
    api_by_id = {a['id']:a for a in ats['artifacts']}
    inv = {x['path']:x for x in receipt['originalArtifactEntries']}
    observed = set()
    for a in receipt['artifacts']:
        actual = api_by_id[a['id']]
        require(actual['name'] == a['name'] and actual['workflow_run']['head_sha'] == HEAD and actual['workflow_run']['id'] == run_id, 'artifact/run identity')
        require(actual['expired'] is False, 'artifact expired at independent fetch')
        zip_path = ROOT/lane/'archives'/(str(a['id'])+'.zip' if lane == 'web' else a['name']+'.zip')
        b = zip_path.read_bytes()
        digest = sha(b)
        require(len(b) == actual['size_in_bytes'] == a['bytes'], 'original ZIP bytes')
        require(actual['digest'] == 'sha256:'+digest and digest == a.get('zipSha256',a.get('sha256')), 'fresh API ZIP digest')
        prefix = 'raw/'+(str(a['id']) if lane=='web' else a['lane'])+'/'
        with zipfile.ZipFile(zip_path) as z:
            fs = safe_zip(z)
            for i in fs:
                name = prefix+i.filename
                require(name in inv and name not in observed, 'original entry inventory '+name)
                observed.add(name)
                exact_bytes(z.read(i.filename),inv[name],'original ZIP member '+name)
                exact_bytes((ROOT/lane/name).read_bytes(),inv[name],'original extracted member '+name)
        artifacts.append({'lane':lane,'id':a['id'],'path':str(zip_path),'bytes':len(b),'sha256':digest,'files':len(fs),'crc':'passed','freshGitHubDigestMatched':True})
    require(observed == set(inv), 'complete original artifact inventory '+lane)
    inventory_total += len(observed)

for a in web['artifacts']:
    for r in a['reports']:
        path = ROOT/'web/raw'/str(a['id'])/r['path']
        d = read(path)
        require(sha(path.read_bytes()) == r['sha256'] and d['status'] == r['status'] == 'passed', 'raw web report '+str(path))
        for e in d.get('engines',[]):
            require(e.get('status') == 'passed', 'web engine status '+str(path))
        for s,h in r.get('sourceHashesIndependentlyMatched',{}).items():
            content = (ROOT/'web/raw/16641241867'/s).read_bytes() if s.startswith('dist/') else source('web/'+s)
            require(sha(content) == h, 'web source binding '+s)
        raw_reports.append({'lane':'web','path':str(path.relative_to(ROOT)),'sha256':sha(path.read_bytes()),'assertions':d.get('assertions'),'status':d['status']})
require(len(raw_reports) == 37, '37 web reports')

suite_dirs = {'wasi':'wasi-preview1','packages':'wasi-packages','concurrency':'wasi-packages','coordinator':'runtime-coordinator','library':'runtime-library'}
for r in proto['rawBrowserReports']:
    path = ROOT/'prototype'/r['path'];d = read(path)
    require(sha(path.read_bytes()) == r['sha256'] and d['status'] == 'passed', 'raw prototype report')
    require(len(d['engines']) == 1 and d['engines'][0]['engine'] == r['engine'] and d['engines'][0]['status'] == 'passed', 'prototype actual engine')
    for name,h in d['hashes'].items():
        require(sha(source('web/experiments/'+suite_dirs[r['suite']]+'/'+name)) == h, 'prototype source binding '+name)
    raw_reports.append({'lane':'prototype','path':str(path.relative_to(ROOT)),'sha256':sha(path.read_bytes()),'assertions':d['assertions'],'status':d['status']})
require(len(raw_reports) == 52 and inventory_total == 1713, '52 raw reports / 1713 original entries')

timer_results = []
for engine in ['chromium','firefox','webkit']:
    d = read(ROOT/'prototype/raw'/engine/'coordinator/report.json')
    require(d['hashes']['test-browser.mjs'] == TIMER_SHA, 'timer harness SHA')
    c = next(c for c in d['engines'][0]['cases'] if c['name']=='actual-preparation-timeout')
    o = c['observation'];w = o['timerWitness'];ev = w['events'];f = c['final'];requests = w['requests']
    require(c['requestedMs'] == o['requestedMs'] == f['limits']['prepareTimeoutMs'] == 2000, 'actual requested 2000 ms')
    require(w['overflow'] == 0 and len(requests) == 2 and [e['sequence'] for e in ev] == list(range(1,len(ev)+1)), 'complete native event sequence')
    require(math.isfinite(c['observedMs']) and o['browserObservedMs'] == c['observedMs'] and o['nodeEndToEndMs'] >= 2000, 'diagnostic browser and monotonic Node interval')
    def one(kind, **props):
        hits = [e for e in ev if e['kind']==kind and all(e.get(k)==v for k,v in props.items())]
        require(len(hits)==1,'unique timer witness '+kind+str(props));return hits[0]
    for idx,req in enumerate(requests):
        record = f['instances'][idx]
        require(req['request']==idx+1 and req['instanceId']==record['id'] and req['generation']==record['generation']==1 and req['requestedMs']==2000 and req['argumentCount']==0 and req['preparingCount']==1, 'native request bound to exact generation')
        require(type(req['nativeId']) is int and req['nativeId']>0, 'actual native timer ID')
        prepared = one('state',instanceId=req['instanceId'],state='PREPARING')
        requested = one('request',request=req['request']);returned = one('return',request=req['request']);cleared = one('clear-return',request=req['request'])
        require(prepared['sequence']<requested['sequence']<returned['sequence']<cleared['sequence'] and returned['nativeId']==cleared['nativeId']==req['nativeId'], 'native registration/cleanup ordering')
    first,second=requests
    enter=one('callback-enter',request=1);leave=one('callback-exit',request=1);term=one('terminate-return',number=1)
    failed=one('state',instanceId=first['instanceId'],state='FAILED')
    require(enter['nativeId']==first['nativeId'] and enter['instanceId']==first['instanceId'] and enter['generation']==first['generation'] and enter['thisIsWindow'] is True and enter['argumentCount']==0 and enter['state']=='PREPARING', 'native callback identity')
    require(one('return',request=1)['sequence']<enter['sequence']<term['sequence']<leave['sequence']<failed['sequence']<one('request',request=2)['sequence'], 'callback causes termination before failure and successor')
    require(term['activeRequest']==1 and term['terminateCalls']==1 and failed['reason']=='preparation-deadline-exceeded','single termination within native callback')
    require(not [e for e in ev if e['kind'].startswith('callback-') and e.get('request')==2], 'successor timer never fired')
    require(one('state',instanceId=second['instanceId'],state='RUNNING_VISIBLE')['sequence']<one('clear-return',request=2)['sequence'], 'successor running then timer cleared')
    require(f['preparing']==f['queued']==f['running']==0 and not f['cleanupFailures'], 'slots released')
    workers=c['native']['workers'];require(len(workers)==2 and [x['terminateCalls'] for x in workers]==[1,1] and not workers[0]['received'], 'both native workers terminated once')
    result=f['instances'][1]['result']
    require(result['status']=='completed' and result['stdout']=='Wut owned WASI program\n' and result['exitCode']==0, 'successor actual Hello result')
    require(any(e['type']=='result' and e['isTrusted'] is True and e['workerId']==result['workerId'] and e['id']==result['id'] for e in workers[1]['received']), 'actual trusted successor result binding')
    controls=o['validatorNegativeControls'];require(len(controls)==6 and all(x['rejected'] is True and x['scope'].startswith('Node-side validator input only;') for x in controls), 'six synthetic validator controls separately labeled')
    timer_results.append({'engine':engine,'requestedNativeMs':2000,'rawBrowserElapsedDiagnosticMs':c['observedMs'],'nodeEndToEndMs':o['nodeEndToEndMs'],'nativeEvents':len(ev),'requests':2,'workerTerminations':[1,1],'successorTrustedResult':True,'syntheticValidatorCases':6})

preview_path=ROOT/'preview-history/preview-live-report.json'
require(sha(preview_path.read_bytes())=='dd359914846e10f83cd9a8c275ce7f26bab510ed273948ebdb8f244cb35c4fde','actual prior Preview303 receipt')
preview=read(preview_path);dist=ROOT/'web/raw/16641241867/dist'
require(len(preview['distribution'])==54,'prior Preview54 files')
require({p.relative_to(dist).as_posix() for p in dist.rglob('*') if p.is_file()}=={e['path'] for e in preview['distribution']},'exact 54 dist paths')
for e in preview['distribution']:exact_bytes((dist/e['path']).read_bytes(),e,'Preview/current dist '+e['path'])
shell=read(dist/'shell-manifest.json');require(shell['build']==BUILD,'actual shell f1')

host=read(ROOT/'prototype/raw/host/host.txt');packages=read(ROOT/'prototype/raw/host/packages/report.json')
require(host['status']==packages['status']=='passed' and host['assertions']==56 and packages['assertions']==55,'actual host111')
old_path=ROOT/'timer-repair-local/original-main-firefox-failed-report.json'
require(sha(old_path.read_bytes())=='357d41632b43dc3cf66f9383cd720ead7f213c4ddc8ba4bf85a703a2084b9814' and read(old_path)['status']=='failed','old Firefox failure retained')
old_zip=ROOT/'prior-main-failure/original-firefox-artifact.zip'
require(sha(old_zip.read_bytes())=='87aa20225e1685f622a577ebef496ab45872ce06f6b695114334f15e5e9ed302','historical original artifact')
with zipfile.ZipFile(old_zip) as z: safe_zip(z)

report={'schema':1,'status':'accepted-functional-ci-evidence-release-gate-still-pending','reviewedAt':datetime.now(timezone.utc).isoformat(),'reviewer':'runtime_adaptive_integration independent read-only review','source':{'actualGitHubHead':HEAD,'freshGitHubTree':TREE,'equivalentLocalCommit':LOCAL,'treeExact':True},'archive':{'path':str(ARCHIVE),'bytes':ARCHIVE.stat().st_size,'sha256':sha(ARCHIVE.read_bytes()),'members':215,'manifestPayloadFiles':214,'manifestPayloadBytes':10085224,'crcAndSafeMembers':'passed','everyManifestHashMatched':True},'jobs':jobs,'originalArtifacts':artifacts,'originalEntriesVerified':inventory_total,'rawReports':raw_reports,'reportCounts':{'web':37,'prototype':15},'sourcePathsIndependentlyHashedFromExactGitTree':len(source_cache),'timerWitnesses':timer_results,'timerHarnessSha256':TIMER_SHA,'static':{'files':54,'build':BUILD,'byteIdenticalToActualPreview303':True,'previewReportSha256':sha(preview_path.read_bytes())},'hostAssertions':{'wasi':56,'packages':55},'priorFirefoxFailurePreserved':{'reportSha256':sha(old_path.read_bytes()),'zipSha256':sha(old_zip.read_bytes()),'status':'failed-history-not-overwritten'},'releaseGate':{'status':'WAIT','independentDurationRun':49030085551,'requiredMinutes':[30,60,120],'noDurationPassInferredFromFunctionalCI':True},'limits':['No browser tests or CI reruns performed by this review.','Fresh read-only GitHub run/job/artifact/commit endpoints plus local byte and raw-event verification only.','Node timer interval includes transport/observation work; raw browser clock remains diagnostic, not exact timer duration.','Synthetic validator cases are not actual runtime failures.','Preview303 is not rerun here; all 54 byte-identical files bind the previously observed result.','No current Production deployment claim from this evidence review.','No physical iPhone/iPad/Safari qualification, game authentication, external game compatibility or general emulation claim.','No release/tag/CI/Production/git writes performed.'],'sourceApiFiles':[{'path':p.relative_to(OUT).as_posix(),'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())} for p in sorted((OUT/'source-api').glob('*.json'))],'verifierSha256':sha(Path(__file__).read_bytes())}
(OUT/'review.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'status':report['status'],'jobs':len(jobs),'originalZipDigests':len(artifacts),'originalEntries':inventory_total,'rawReports':len(raw_reports),'distFiles':54,'sourcePaths':len(source_cache),'reviewSha256':sha((OUT/'review.json').read_bytes())}))
