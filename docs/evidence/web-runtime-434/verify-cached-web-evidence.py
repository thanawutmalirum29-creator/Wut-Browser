#!/usr/bin/env python3
"""Run the candidate's unchanged Web evidence gate against downloaded GitHub originals.

Only transport is replaced: API GETs read retained API JSON and `gh api .../zip`
copies the connector-downloaded original ZIP. Candidate predicates, producer
selection, digest checks, archive safety and report validators remain unchanged.
This performs evidence validation; it does not rerun product tests.
"""
import argparse
import datetime
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
parser = argparse.ArgumentParser()
parser.add_argument('lane', choices=['web', 'runtime'])
parser.add_argument('--repo', type=Path, required=True)
parser.add_argument('--evidence', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
repo, evidence_root, output = args.repo.resolve(), args.evidence.resolve(), args.output.resolve()
output.mkdir(parents=True, exist_ok=False)
os.chdir(repo)
spec = importlib.util.spec_from_file_location('candidate_web_gate', repo / 'scripts/merge_evidence.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
workflow = 'web' if args.lane == 'web' else 'web-experiments'
expected_head = '434f871de9c3c6f54036ac0fe4221cbccac7a4a2'
expected_merge = '36ee0920b6d81bb4ca52d61db6fde5af58c5597f'
expected_tree = '27dc51f577d2c1bec47b9810baa6bf3ff89d3cbe'
metadata_paths = {kind: evidence_root / 'raw' / f'api-final-{args.lane}-{kind}.json'
                  for kind in ['run', 'jobs', 'artifacts']}
metadata = {kind: json.loads(path.read_text()) for kind, path in metadata_paths.items()}
run = metadata['run']
run_id, attempt = run['id'], run['run_attempt']
api_cache = {
    f'actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100': metadata['jobs'],
    f'actions/runs/{run_id}/artifacts?per_page=100': metadata['artifacts'],
}

def cached_api(path):
    if path not in api_cache:
        raise ValueError('No retained API response for ' + path)
    return api_cache[path]

real_run = subprocess.run

def cached_zip_command(command, *positional, **kwargs):
    if isinstance(command, list) and command[:2] == ['gh', 'api']:
        match = re.fullmatch(r'repos/thanawutmalirum29-creator/Wut-Browser/actions/artifacts/(\d+)/zip', command[2])
        if not match or positional or kwargs.get('stdout') is None:
            raise ValueError('Unsupported artifact transport request')
        archive = evidence_root / 'archives' / ('original-' + match[1] + '.zip')
        with archive.open('rb') as src:
            shutil.copyfileobj(src, kwargs['stdout'])
        return subprocess.CompletedProcess(command, 0)
    return real_run(command, *positional, **kwargs)

gate.api = cached_api
gate.subprocess.run = cached_zip_command
result = {
    'reviewer': 'Agent 2 / web_streaming',
    'reviewedAtUTC': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'workflow': workflow, 'run': run_id, 'attempt': attempt,
    'expectedHead': expected_head, 'expectedMerge': expected_merge, 'expectedTree': expected_tree,
    'validatorPath': 'scripts/merge_evidence.py',
    'validatorSHA256': hashlib.sha256((repo / 'scripts/merge_evidence.py').read_bytes()).hexdigest(),
    'transport': 'Retained actual GitHub API responses and digest-verified original connector ZIPs; validator predicates unchanged.',
    'metadataSHA256': {kind: hashlib.sha256(path.read_bytes()).hexdigest() for kind, path in metadata_paths.items()},
    'localProductTestsExecuted': False,
    'status': 'running',
}
try:
    gate.verify_run(run, workflow, expected_head, 'pull_request')
    gate.check(gate.git('rev-parse', 'HEAD', 'HEAD^{tree}').splitlines() == [expected_merge, expected_tree],
               'Verification checkout differs from the tested PR merge')
    pr = json.loads((evidence_root / 'raw/api-initial-pr.json').read_text())
    gate.check(pr['number'] == 31 and pr['head']['sha'] == expected_head and pr['merge_commit_sha'] == expected_merge,
               'Wrong retained PR identity')
    gate.check(gate.git('show', '-s', '--format=%P', expected_merge).split() == [pr['base']['sha'], expected_head],
               'Wrong PR merge parents')
    gate.check(gate.git('rev-parse', expected_head + '^{tree}') == expected_tree,
               'Candidate and synthetic merge trees differ')
    actual = gate.Evidence(run)
    planner = actual.for_job('evidence')
    receipt = planner.receipt(output / 'decision')
    gate.check(receipt['workflow'] == workflow and receipt['commit'] == expected_merge
               and receipt['tree'] == expected_tree and receipt['pr'] == 31 and receipt['mode'] == 'test',
               'Wrong source receipt identity or mode')
    required_environment = ['ImageOS', 'ImageVersion', 'RUNNER_ARCH', 'RUNNER_OS', 'chrome']
    gate.check(all(receipt['environment'].get(key) for key in required_environment),
               'Missing recorded CI environment identity')
    gate.verify_web(actual, workflow, expected_merge, output / 'validated')
    result.update(status='passed', sourceReceipt=receipt, artifacts=actual.downloaded,
                  requiredJobs=list(gate.web_inventory(workflow)),
                  scope='Existing Web evidence gate on the frozen PR source. No release, deployment, physical Safari, third-party gameplay or continuous-duration qualification is inferred.')
except Exception as error:
    result.update(status='failed', error=type(error).__name__ + ': ' + str(error))
    (output / 'verification.json').write_text(json.dumps(result, indent=2) + '\n')
    raise
finally:
    gate.subprocess.run = real_run
(output / 'verification.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'workflow': workflow, 'status': result['status'], 'run': run_id,
                  'jobs': len(result.get('requiredJobs', [])), 'artifacts': len(result.get('artifacts', {}))}))
