#!/usr/bin/env python3
"""Package only the unsigned extension's five runtime files; never publish."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FILES = ('manifest.json', 'background.js', 'manager.html', 'manager.css', 'manager.js')
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
args.output.parent.mkdir(parents=True, exist_ok=True)
if args.output.exists():
    raise SystemExit('Choose a new output path; existing packages are not overwritten.')
manifest = json.loads((ROOT / 'manifest.json').read_text())
assert sorted(manifest['permissions']) == ['contextualIdentities', 'cookies', 'storage']
assert not manifest.get('host_permissions') and not manifest.get('content_scripts')
hashes = {}
with zipfile.ZipFile(args.output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for name in FILES:
        content = (ROOT / name).read_bytes()
        metadata = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        metadata.compress_type = zipfile.ZIP_DEFLATED
        metadata.external_attr = 0o644 << 16
        archive.writestr(metadata, content)
        hashes[name] = hashlib.sha256(content).hexdigest()
report = {'unsignedDeveloperPrototype': True, 'version': manifest['version'],
          'zipSha256': hashlib.sha256(args.output.read_bytes()).hexdigest(), 'files': hashes}
args.output.with_suffix('.sha256.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report, indent=2))
