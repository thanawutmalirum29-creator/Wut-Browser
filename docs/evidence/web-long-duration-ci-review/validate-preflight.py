from pathlib import Path
import datetime, hashlib, json, os, shutil, subprocess
import yaml

ROOT = Path('/workspace/scratch/42faeb953c7a')
SOURCE = ROOT / 'Wut-Browser-web-soak'
OUT = ROOT / 'web-test-tools/long-duration-review-final'
TEMP = OUT / 'preflight-fixtures'
NODE = Path('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node')
MODULES = NODE.parent / 'node_modules'
if not (MODULES / 'playwright').exists():
    MODULES = Path('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules')
TEMP.mkdir(exist_ok=False)
SCRIPT = TEMP / 'web/tests/runtime-soak.mjs'
SCRIPT.parent.mkdir(parents=True)
for name in ['runtime-soak.mjs', 'runtime-visibility-witness.mjs']:
    shutil.copyfile(SOURCE / 'web/tests' / name, SCRIPT.parent / name)
(TEMP / 'web/node_modules').symlink_to(MODULES, target_is_directory=True)
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
paths = ['web/tests/runtime-soak.mjs', 'web/tests/runtime-visibility-witness.mjs', 'web/docs/LONG_DURATION_TESTING.md', '.github/workflows/web-runtime-soak.yml']
source_hashes = {p: sha(SOURCE / p) for p in paths}
assert sha(SCRIPT) == source_hashes['web/tests/runtime-soak.mjs']
assert sha(SCRIPT.parent / 'runtime-visibility-witness.mjs') == source_hashes['web/tests/runtime-visibility-witness.mjs']
report = {'schema':1, 'scope':'Input-only preflight and shell pipeline verification; no browser or long-duration run. Fixtures are deliberately invalid, not qualified product builds.', 'started':datetime.datetime.now(datetime.timezone.utc).isoformat(), 'source':source_hashes, 'cases':[], 'browserLaunchPreventedBy':'nonexistent executable path in every invocation'}
base_env = dict(os.environ)
for key in ['WUT_SOAK_MINUTES', 'WUT_SOAK_DIST', 'WUT_SOAK_EVIDENCE', 'WUT_SOAK_EXPECT_BUILD']:
    base_env.pop(key, None)
base_env['WUT_TEST_CHROMIUM_EXECUTABLE'] = str(TEMP / 'browser-that-must-not-exist')
assert not Path(base_env['WUT_TEST_CHROMIUM_EXECUTABLE']).exists()
def case(label, expected, overrides=None, absent=()):
    env = base_env | {'WUT_SOAK_DIST':str(TEMP / 'missing-distribution'), 'WUT_SOAK_EVIDENCE':str(TEMP / ('output-' + str(len(report['cases']))))}
    env.update(overrides or {})
    for key in absent:
        env.pop(key, None)
    result = subprocess.run([str(NODE), str(SCRIPT)], env=env, capture_output=True, text=True, timeout=10)
    combined = result.stdout + result.stderr
    assert result.returncode != 0 and expected in combined, (label, result.returncode, combined)
    report['cases'].append({'label':label, 'exitCode':result.returncode, 'expectedFailureObserved':expected, 'stdout':result.stdout, 'stderr':result.stderr})
duration_error = 'WUT_SOAK_MINUTES must be exactly 30, 60 or 120'
for value in ['', '0', '1', '29', '31', '59', '61', '119', '121', '120.0', '030', ' 60', '60 ', 'NaN', 'Infinity', '1e2']:
    case('reject-duration-' + repr(value), duration_error, {'WUT_SOAK_MINUTES':value})
for value in ['30', '60', '120']:
    case('valid-duration-stops-at-missing-dist-' + value, 'ENOENT', {'WUT_SOAK_MINUTES':value})
case('default-120-stops-at-missing-dist', 'ENOENT', absent=('WUT_SOAK_MINUTES',))
fixture_root = TEMP / 'manifest-fixtures'
fixture_root.mkdir()
valid = {'schema':1, 'base':'/', 'build':'b8d8d5df3e8be268ac7de208'}
for label, replacement in [('schema', {'schema':0}), ('base', {'base':'/nested/'}), ('array-build', {'build':[valid['build']]}), ('short-build', {'build':'b8'}), ('uppercase-build', {'build':valid['build'].upper()})]:
    folder = fixture_root / label
    folder.mkdir()
    (folder / 'shell-manifest.json').write_text(json.dumps(valid | replacement))
    case('reject-manifest-' + label, 'A valid root-path shell build is required.', {'WUT_SOAK_MINUTES':'30', 'WUT_SOAK_DIST':str(folder)})
good_fixture = fixture_root / 'valid-preflight-only'
good_fixture.mkdir()
(good_fixture / 'shell-manifest.json').write_text(json.dumps(valid))
case('reject-evidence-equal-dist', 'Evidence must be outside the immutable distribution.', {'WUT_SOAK_DIST':str(good_fixture), 'WUT_SOAK_EVIDENCE':str(good_fixture)})
case('reject-evidence-inside-dist', 'Evidence must be outside the immutable distribution.', {'WUT_SOAK_DIST':str(good_fixture), 'WUT_SOAK_EVIDENCE':str(good_fixture / 'nested-output')})
case('reject-substituted-build', 'Unexpected distribution build; no gate runs on substituted product bytes.', {'WUT_SOAK_DIST':str(good_fixture), 'WUT_SOAK_EXPECT_BUILD':'0' * 24})
old_evidence = TEMP / 'existing-evidence'
old_evidence.mkdir()
sentinel = old_evidence / 'earlier-attempt.txt'
sentinel.write_text('Earlier raw attempt must remain unchanged.\n')
sentinel_before = sha(sentinel)
case('reject-nonempty-evidence', 'Evidence directory is not empty;', {'WUT_SOAK_DIST':str(good_fixture), 'WUT_SOAK_EVIDENCE':str(old_evidence)})
assert sha(sentinel) == sentinel_before and list(old_evidence.iterdir()) == [sentinel]
report['existingEvidencePreserved'] = {'sha256':sentinel_before, 'files':1}
symlink_fixture = fixture_root / 'symlink-asset'
symlink_fixture.mkdir()
(symlink_fixture / 'shell-manifest.json').write_text(json.dumps(valid))
(symlink_fixture / 'alias').symlink_to(good_fixture / 'shell-manifest.json')
case('reject-non-file-inventory-asset', 'Non-file asset in immutable distribution.', {'WUT_SOAK_DIST':str(symlink_fixture)})
for name in ['runtime-soak.mjs', 'runtime-visibility-witness.mjs']:
    result = subprocess.run([str(NODE), '--check', str(SOURCE / 'web/tests' / name)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
report['syntaxChecks'] = ['runtime-soak.mjs', 'runtime-visibility-witness.mjs']
workflow = yaml.load((SOURCE / '.github/workflows/web-runtime-soak.yml').read_text(), Loader=yaml.BaseLoader)
assert workflow['on']['push']['branches'] == ['feature/web-long-run-ci']
assert workflow['on']['workflow_dispatch']['inputs']['minutes']['options'] == ['120', '60', '30']
assert workflow['concurrency']['cancel-in-progress'] == 'false'
assert workflow['permissions'] == {'contents':'read'}
job = workflow['jobs']['foreground-soak']
assert job['timeout-minutes'] == '150' and job['defaults']['run']['shell'] == 'bash'
exercise = next(step for step in job['steps'] if step.get('name') == 'Exercise actual tabs, panes, Workers and advancing saves')
assert 'node tests/runtime-soak.mjs 2>&1 | tee test-results/runtime-soak/run.log' in exercise['run']
assert next(step for step in job['steps'] if 'upload-artifact' in step.get('uses',''))['if'] == 'always()'
report['workflowParse'] = {'branch':'feature/web-long-run-ci', 'options':['120','60','30'], 'cancelInProgress':False, 'permission':'contents:read', 'timeoutMinutes':150, 'stderrCapturedByTee':True, 'artifactAlways':True}
result = subprocess.run(['/bin/bash', '--noprofile', '--norc', '-eo', 'pipefail', '-c', '"$WUT_NODE" -e \'process.stderr.write("bounded-pipeline-failure\\n"); process.exitCode = 7\' 2>&1 | tee "$WUT_PIPE_LOG"'], env=dict(os.environ) | {'WUT_NODE':str(NODE), 'WUT_PIPE_LOG':str(OUT / 'pipeline-negative-control.log')}, capture_output=True, text=True)
assert result.returncode == 7
assert (OUT / 'pipeline-negative-control.log').read_text() == 'bounded-pipeline-failure\n'
report['actualPipelineFailureControl'] = {'exitCode':result.returncode, 'stderrPreserved':True, 'stdout':result.stdout, 'stderr':result.stderr}
snapshot_root = ROOT / 'web-test-tools/runtime-adaptive-sparse-final-b8d8d5df'
snapshot = json.loads((snapshot_root / 'snapshot.json').read_text())
actual = {str(p.relative_to(snapshot_root/'dist')):sha(p) for p in sorted((snapshot_root/'dist').rglob('*')) if p.is_file()}
assert actual == snapshot['files']
report['knownImmutableProductInventory'] = {'build':snapshot['build'], 'fileCount':len(actual), 'exactSnapshotMatch':True, 'snapshotSha256':sha(snapshot_root/'snapshot.json')}
assert {p:sha(SOURCE/p) for p in paths} == source_hashes
report['sourceStillUnchanged'] = True
report['status'] = 'passed-input-and-pipeline-checks-only'
report['caseCount'] = len(report['cases'])
report['finished'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
(OUT / 'preflight-report.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps({'status':report['status'], 'caseCount':report['caseCount'], 'reportSha256':sha(OUT/'preflight-report.json')}))
