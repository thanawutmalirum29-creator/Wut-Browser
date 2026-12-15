#!/usr/bin/env python3
"""Read-only verification of five explicitly selected redundant installer downloads."""
import concurrent.futures
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import tarfile
import time
import zipfile

BASE = Path('/workspace/scratch/a3dade00c754/android-toolchain')
OUT = Path('/workspace/scratch/a3dade00c754/evidence/web/toolchain-installer-audit')
OUT.mkdir(parents=True, exist_ok=True)
JDK = BASE / 'jdk-21.0.2'

def digest_stream(stream):
    h = hashlib.sha256()
    while block := stream.read(1024 * 1024):
        h.update(block)
    return h.hexdigest()

def digest_file(path):
    with path.open('rb') as stream:
        return digest_stream(stream)

def inspect_member(root, relative, kind, size, link=None, mode=None):
    parts = PurePosixPath(relative).parts
    assert not relative.startswith('/') and '..' not in parts
    path = root.joinpath(*parts)
    row = {'path': relative or '.', 'type': kind, 'archiveBytes': size}
    try:
        info = path.lstat()
        if kind == 'directory':
            ok = path.is_dir()
        elif kind == 'symlink':
            ok = path.is_symlink() and os.readlink(path) == link
            row['linkTarget'] = link
        elif kind == 'hardlink':
            ok = path.is_file()
            row['linkTarget'] = link
        else:
            ok = path.is_file() and not path.is_symlink() and info.st_size == size
            if mode and mode & 0o111:
                ok = ok and os.access(path, os.X_OK)
                row['archiveExecutable'] = True
        row.update(installedBytes=info.st_size, matched=ok)
    except FileNotFoundError:
        row.update(matched=False, missing=True)
    return row

def command(argv, expected):
    env = os.environ.copy()
    env['JAVA_HOME'] = str(JDK)
    env['GRADLE_USER_HOME'] = str(BASE / 'gradle-cache')
    start = time.monotonic()
    result = subprocess.run([str(a) for a in argv], cwd=BASE, env=env,
        capture_output=True, text=True, timeout=45)
    output = result.stdout + result.stderr
    return {'argv': [str(a) for a in argv], 'exitCode': result.returncode,
        'elapsedSeconds': round(time.monotonic() - start, 3),
        'output': output, 'expectedOutputSubstring': expected,
        'passed': result.returncode == 0 and expected in output}

SPECS = [
    {'archive': 'platform-tools.zip', 'prefix': 'platform-tools',
     'installed': 'sdk/platform-tools',
     'critical': ['adb', 'fastboot', 'source.properties'],
     'commands': [('adb', ['version'], 'Android Debug Bridge version'),
                  ('fastboot', ['--version'], 'fastboot version')]},
    {'archive': 'buildtools35.zip', 'prefix': 'android-15',
     'installed': 'sdk/build-tools/35.0.0',
     'critical': ['aapt2', 'aapt', 'aidl', 'zipalign', 'apksigner',
                  'd8', 'lib/d8.jar', 'lib/apksigner.jar', 'source.properties'],
     'commands': [('aapt2', ['version'], 'Android Asset Packaging Tool'),
                  ('d8', ['--version'], 'D8'),
                  ('apksigner', ['version'], '0.9')]},
    {'archive': 'platform36.zip', 'prefix': 'android-36',
     'installed': 'sdk/platforms/android-36',
     'critical': ['android.jar', 'core-for-system-modules.jar',
                  'framework.aidl', 'source.properties'],
     'commands': []},
    {'archive': 'gradle.zip', 'prefix': 'gradle-8.13',
     'installed': 'gradle-8.13',
     'critical': ['bin/gradle', 'lib/gradle-launcher-8.13.jar',
                  'lib/plugins/gradle-wrapper-main-8.13.jar'],
     'commands': [('bin/gradle', ['--offline', '--no-daemon', '--version'], 'Gradle 8.13')]},
    {'archive': 'jdk.tar.gz', 'prefix': 'jdk-21.0.2',
     'installed': 'jdk-21.0.2',
     'critical': ['bin/java', 'bin/javac', 'lib/server/libjvm.so', 'lib/modules', 'release'],
     'commands': [('bin/java', ['-version'], '21.0.2'),
                  ('bin/javac', ['-version'], 'javac 21.0.2')]}
]

def audit(spec):
    archive = BASE / 'downloads' / spec['archive']
    root = BASE / spec['installed']
    original = archive.stat()
    result = {'archive': str(archive), 'archiveBytes': original.st_size,
        'archiveSha256': digest_file(archive), 'installedDistribution': str(root),
        'archivePrefix': spec['prefix'], 'criticalMatches': [], 'probes': [],
        'removedAnything': False}
    rows = []
    critical = set(spec['critical'])
    found = set()
    def relative(name):
        path = PurePosixPath(name)
        assert path.parts and path.parts[0] == spec['prefix'], name
        return PurePosixPath(*path.parts[1:]).as_posix() if len(path.parts) > 1 else ''
    def compare(name, stream):
        installed = root / name
        source_hash = digest_stream(stream)
        target_hash = digest_file(installed)
        result['criticalMatches'].append({'archiveMember': spec['prefix'] + '/' + name,
            'installedPath': str(installed), 'bytes': installed.stat().st_size,
            'archiveMemberSha256': source_hash, 'installedSha256': target_hash,
            'matched': source_hash == target_hash})
        found.add(name)
    if archive.suffix == '.zip':
        with zipfile.ZipFile(archive) as z:
            for info in z.infolist():
                rel = relative(info.filename)
                mode = info.external_attr >> 16
                kind = 'directory' if info.is_dir() else ('symlink' if stat.S_ISLNK(mode) else 'file')
                link = z.read(info).decode() if kind == 'symlink' else None
                rows.append(inspect_member(root, rel, kind, info.file_size, link, mode))
                if rel in critical:
                    with z.open(info) as stream:
                        compare(rel, stream)
    else:
        with tarfile.open(archive, 'r|gz') as t:
            for member in t:
                rel = relative(member.name)
                kind = 'directory' if member.isdir() else 'symlink' if member.issym() else 'hardlink' if member.islnk() else 'file' if member.isfile() else 'unsupported'
                rows.append(inspect_member(root, rel, kind, member.size, member.linkname, member.mode))
                if kind == 'unsupported':
                    rows[-1]['matched'] = False
                if rel in critical:
                    with t.extractfile(member) as stream:
                        compare(rel, stream)
    assert found == critical, (spec['archive'], critical - found)
    failures = [row for row in rows if not row['matched']]
    result.update(archiveMemberCount=len(rows),
        regularFileCount=sum(row['type'] == 'file' for row in rows),
        missingOrMismatchedMembers=failures,
        installedInventoryComplete=not failures)
    inventory = json.dumps(rows, separators=(',', ':')).encode()
    inventory_path = OUT / (spec['archive'] + '.inventory.json.gz')
    inventory_path.write_bytes(gzip.compress(inventory, mtime=0))
    result['inventory'] = {'path': str(inventory_path),
        'uncompressedSha256': hashlib.sha256(inventory).hexdigest(),
        'gzipSha256': digest_file(inventory_path)}
    for executable, arguments, expected in spec['commands']:
        result['probes'].append(command([root / executable, *arguments], expected))
    if spec['archive'] == 'platform36.zip':
        with zipfile.ZipFile(root / 'android.jar') as jar:
            bad = jar.testzip()
            required = ['android/app/Activity.class', 'android/os/Build.class',
                        'android/webkit/WebView.class']
            result['androidJarCheck'] = {'crcFailureMember': bad,
                'requiredClassEntries': required,
                'requiredClassesPresent': all(jar.getinfo(name).file_size > 0 for name in required),
                'passed': bad is None and all(jar.getinfo(name).file_size > 0 for name in required)}
    after = archive.stat()
    result['archiveUnchangedDuringAudit'] = original.st_size == after.st_size and original.st_mtime_ns == after.st_mtime_ns
    result['eligibleForRootToRemoveRedundantDownload'] = (
        result['installedInventoryComplete'] and result['archiveUnchangedDuringAudit']
        and all(row['matched'] for row in result['criticalMatches'])
        and all(probe['passed'] for probe in result['probes'])
        and result.get('androidJarCheck', {'passed': True})['passed'])
    (OUT / (spec['archive'] + '.review.json')).write_text(json.dumps(result, indent=2) + '\n')
    return result

with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    results = list(pool.map(audit, SPECS))
receipt = {'scope': 'Only the five explicitly selected installer downloads; no source, cache, test artifacts or archives deleted.',
    'installedDistributionsModified': False, 'buildsLaunched': False,
    'versionProbesOnly': True, 'archives': results,
    'totalArchiveBytes': sum(r['archiveBytes'] for r in results),
    'allEligibleForRootRemoval': all(r['eligibleForRootToRemoveRedundantDownload'] for r in results)}
path = OUT / 'installer-redundancy-review.json'
path.write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps({'receipt': str(path), 'sha256': digest_file(path),
    'totalArchiveBytes': receipt['totalArchiveBytes'],
    'allEligible': receipt['allEligibleForRootRemoval'],
    'results': [{'archive': Path(r['archive']).name,
        'members': r['archiveMemberCount'], 'criticalMatches': len(r['criticalMatches']),
        'eligible': r['eligibleForRootToRemoveRedundantDownload'],
        'mismatches': len(r['missingOrMismatchedMembers']),
        'probeResults': [p['passed'] for p in r['probes']]} for r in results]}))
