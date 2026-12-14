import hashlib
import json
import pathlib
import shutil
import sys
import tarfile
import zipfile

base = pathlib.Path('/workspace/scratch/a3dade00c754/evidence/qa')
output = pathlib.Path('/workspace/scratch/a3dade00c754/ci-browser')
output.mkdir(exist_ok=True)
archive = base / 'cloud-image-16817803270.zip'
records = []
libraries = len(sys.argv) > 1 and sys.argv[1] == '--libraries'
with zipfile.ZipFile(archive) as z:
    for name in ['SHA256SUMS', 'image.txt', 'source.txt', 'container.log']:
        print(name + ': ' + z.read(name).decode().strip(), flush=True)
    image = 'wut-cloud-host-0.2.1.docker.tar.gz'
    with tarfile.open(fileobj=z.open(image), mode='r|gz') as outer:
        for member in outer:
            if not member.isfile():
                continue
            if member.name.endswith('.json') and member.size < 100000:
                (base / ('docker-' + pathlib.PurePosixPath(member.name).name)).write_bytes(outer.extractfile(member).read())
            if member.size < 1000000 or not (member.name.endswith('layer.tar') or '/blobs/' in '/' + member.name):
                continue
            try:
                with tarfile.open(fileobj=outer.extractfile(member), mode='r|*') as layer:
                    for entry in layer:
                        relative = pathlib.PurePosixPath(entry.name)
                        if relative.is_absolute() or '..' in relative.parts:
                            raise ValueError('Unsafe layer path')
                        browser_file = str(relative).startswith('usr/lib/chromium/') or str(relative).startswith('usr/share/chromium/')
                        library_file = str(relative).startswith('usr/lib/x86_64-linux-gnu/') and relative.name.startswith(('libopenh264.', 'libFLAC.', 'libdav1d.'))
                        if not (library_file if libraries else browser_file):
                            continue
                        target = output / relative
                        if entry.isdir():
                            target.mkdir(parents=True, exist_ok=True)
                        elif entry.isfile():
                            target.parent.mkdir(parents=True, exist_ok=True)
                            h = hashlib.sha256()
                            with layer.extractfile(entry) as source, target.open('wb') as dest:
                                while chunk := source.read(1024*1024):
                                    dest.write(chunk); h.update(chunk)
                            target.chmod(entry.mode & 0o777)
                            records.append({'path':str(relative), 'bytes':entry.size, 'sha256':h.hexdigest(), 'layer':member.name, 'mode':oct(entry.mode)})
                        elif entry.issym():
                            link = pathlib.PurePosixPath(entry.linkname)
                            if link.is_absolute() or '..' in link.parts:
                                raise ValueError('Unsafe library link')
                            target.parent.mkdir(parents=True, exist_ok=True)
                            target.symlink_to(str(link))
                            records.append({'path':str(relative), 'link':str(link), 'bytes':0, 'layer':member.name})
                        elif entry.islnk():
                            print('NOT EXTRACTED HARDLINK ' + str(relative) + ' -> ' + entry.linkname, flush=True)
            except tarfile.ReadError:
                continue
(base / ('extracted-ci-libraries.json' if libraries else 'extracted-ci-browser.json')).write_text(json.dumps({'artifact':16817803270, 'artifactSha256':'4e504c3d46c4206213aa115e0f3ab6cd4d88d60c5966a12a926154d7878f56d9', 'files':records}, indent=2) + '\n')
print(json.dumps({'files':len(records), 'bytes':sum(r['bytes'] for r in records)}), flush=True)
