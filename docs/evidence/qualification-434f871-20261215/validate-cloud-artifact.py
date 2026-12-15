"""Validate one original Cloud report using its exact tested validator and Git tree.

This read-only evidence helper does not modify tests, gates, reports or source.
"""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import subprocess
from zipfile import ZipFile

p = argparse.ArgumentParser()
p.add_argument('--repo', required=True, type=Path)
p.add_argument('--source', required=True)
p.add_argument('--zip', required=True, type=Path)
p.add_argument('--digest', required=True)
p.add_argument('--size', required=True, type=int)
p.add_argument('--streams', required=True, type=int)
p.add_argument('--minutes', required=True, type=int)
p.add_argument('--run', required=True, type=int)
p.add_argument('--job', required=True, type=int)
p.add_argument('--artifact', required=True, type=int)
p.add_argument('--attempt', required=True, type=int)
p.add_argument('--out', required=True, type=Path)
a = p.parse_args()
def git(*args):
    return subprocess.check_output(['git', *args], cwd=a.repo)
def sha(body):
    return hashlib.sha256(body).hexdigest()
body = a.zip.read_bytes()
assert len(body) == a.size, 'GitHub artifact size mismatch'
assert sha(body) == a.digest.removeprefix('sha256:'), 'GitHub artifact digest mismatch'
source = git('rev-parse', a.source + '^{commit}').decode().strip()
assert source == a.source, 'Require an exact full commit ID'
tree = git('rev-parse', a.source + '^{tree}').decode().strip()
paths = git('ls-tree', '-r', '--name-only', source).decode().splitlines()
explicit = {'cloud/test/multiscreen.mjs', 'cloud/package-lock.json',
            'web/public/runtime/orbit-worker.js', 'web/public/runtime/orbit-core.wasm'}
selected = explicit | {path for path in paths if PurePosixPath(path).parent.as_posix() in
    {'cloud', 'app/src/main/assets/cloud'} and PurePosixPath(path).suffix in {'.js', '.mjs', '.css', '.html'}}
assert explicit.issubset(paths)
expected = {path: sha(git('show', source + ':' + path)) for path in sorted(selected)}
name = f'streams-{a.streams}-{a.minutes}.json'
with ZipFile(a.zip) as archive:
    assert archive.testzip() is None, 'Corrupt archive member'
    candidates = [path for path in archive.namelist() if PurePosixPath(path).name == name]
    assert len(candidates) == 1, 'Missing or duplicate raw report'
    raw = archive.read(candidates[0])
report = json.loads(raw)
assert report['source'] == source and report['sha256'] == expected, 'Source/input inventory mismatch'
validator = git('show', source + ':scripts/cloud_evidence.py')
namespace = {'__name__': 'exact_tested_cloud_evidence', '__file__': f'{source}:scripts/cloud_evidence.py'}
exec(compile(validator, namespace['__file__'], 'exec'), namespace)
result = namespace['validate_report'](report, a.streams, a.minutes, source, expected)
receipt = {'run': a.run, 'attempt': a.attempt, 'job': a.job, 'artifact': a.artifact,
    'zipBytes': len(body), 'zipSha256': sha(body), 'reportSha256': sha(raw),
    'source': source, 'tree': tree, 'inputCount': len(expected), 'allInputHashesMatch': True,
    'validatorSha256': sha(validator), 'validatorPassed': True,
    'checkpointCount': len(report['checkpoints']), 'result': result,
    'scope': 'Chromium, owned Orbit game, independent HTTPS loopback servers on one machine',
    'gateScope': 'This one original workload only; does not infer any other workload, device, WAN or release gate.'}
a.out.parent.mkdir(parents=True, exist_ok=True)
a.out.write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps({'source': source, 'streams': a.streams, 'minutes': a.minutes,
    'status': 'passed', 'inputs': len(expected), 'checkpoints': len(report['checkpoints']),
    'durationMs': report['durationMs'], 'frames': sum(t['frames'] for t in report['totals']),
    'reportSha256': sha(raw)}))
