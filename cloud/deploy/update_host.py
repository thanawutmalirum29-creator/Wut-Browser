"""Local Direct Host maintenance. Invoked by the opt-in timer, never with remote arguments."""
from pathlib import Path
from base64 import b64decode
from hashlib import sha256
import json
import os
import re
import subprocess
import tempfile
import time

ROOT = Path('/opt/wut-direct')
PENDING = ROOT / 'switch.json'
DOWNLOADS = 'https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/'
COMPOSE = ['docker', 'compose', '-p', 'wut-direct', '-f', 'compose.host.yaml']
PIN = Path(__file__).with_name('release.pub')


def run(*args, timeout=30, **kwargs):
    return subprocess.check_output(args, timeout=timeout, **kwargs).decode().strip()


def command(*args):
    return run(*COMPOSE, 'exec', '-T', 'host', 'node', 'deploy/container.cjs', *args, timeout=45)


def wanted():
    nonce = json.loads(command('pending'))['nonce']
    if nonce is not None and not re.fullmatch('[a-f0-9]{64}', nonce):
        raise ValueError('Invalid request ID')
    return nonce


def fetch(url, dest, maximum, timeout):
    run('curl', '--proto', '=https', '--proto-redir', '=https', '-fsSL', '--connect-timeout', '12',
        '--max-time', str(timeout), '--max-filesize', str(maximum), '--continue-at', '-', '-o', dest, url,
        timeout=timeout+5)
    if not 0 < dest.stat().st_size <= maximum:
        raise ValueError('Invalid transfer size')


def version(value):
    if not re.fullmatch(r'(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})', value):
        raise ValueError('Invalid release version')
    return tuple(map(int, value.split('.')))


def verified(manifest, pin=PIN):
    env = json.loads(manifest.read_bytes())
    payload = b64decode(env['payload'], validate=True)
    with tempfile.NamedTemporaryFile() as sig:
        sig.write(b64decode(env['signature'], validate=True))
        sig.flush()
        run('openssl', 'dgst', '-sha256', '-verify', pin, '-signature', sig.name, input=payload)
    body = json.loads(payload)
    if body['format'] != 'wut-delivery-v1' or not re.fullmatch('[a-f0-9]{64}', body['imageSha256']):
        raise ValueError('Wrong delivery manifest')
    if type(body['imageSize']) is not int or not 1_000_000 <= body['imageSize'] <= 1024**3:
        raise ValueError('Invalid image size')
    version(body['version'])
    return body


def activate(image, prebuilt=False):
    # The UI cannot provide image names, shell commands, volumes, credentials or host paths.
    if not re.fullmatch('sha256:[a-f0-9]{64}', image):
        raise ValueError('Invalid local image')
    stack = COMPOSE + ['-f', 'compose.direct.yaml']
    if prebuilt:
        stack += ['-f', 'compose.prebuilt.yaml']
    with tempfile.NamedTemporaryFile() as override:
        override.write(json.dumps({'services': {'host': {'image': image, 'pull_policy': 'never'}}}).encode())
        override.flush()
        stack += ['-f', override.name]
        run(*stack, 'up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--force-recreate', 'host', timeout=75)
    for _ in range(12):
        try:
            live = json.loads(command('health'))
            if live.get('live') and live.get('enabled'):
                command('verify')
                return
        except (ValueError, subprocess.SubprocessError):
            pass
        time.sleep(3)
    raise RuntimeError('Host verification failed')


def remember(info):
    temp = PENDING.with_suffix('.tmp')
    temp.write_text(json.dumps(info))
    os.replace(temp, PENDING)


def recover():
    saved = json.loads(PENDING.read_text())
    os.environ.update(saved['routing'])
    activate(saved['old'], saved['prebuilt'])
    PENDING.unlink()


def update(nonce):
    with tempfile.TemporaryDirectory() as folder:
        manifest = Path(folder) / 'manifest.json'
        fetch(DOWNLOADS + 'latest/download/wut-update.json', manifest, 32768, 25)
        receipt = verified(manifest)
    target = receipt['version']
    current = run(*COMPOSE, 'exec', '-T', 'host', 'node', '-p', 'require("./public/package.json").version')
    if version(target) <= version(current):
        return 'current'
    digest = receipt['imageSha256']
    bundle = ROOT / ('host-' + digest + '.tar.gz')
    if not bundle.exists() or bundle.stat().st_size < receipt['imageSize']:
        fetch(DOWNLOADS + f'download/v{target}/wut-cloud-host-{target}.docker.tar.gz', bundle, 1024**3, 480)
    with bundle.open('rb') as stream:
        hasher = sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            hasher.update(chunk)
        if hasher.hexdigest() != digest or bundle.stat().st_size != receipt['imageSize']:
            bundle.unlink()
            raise ValueError('Host image integrity failure')
    run('docker', 'load', '-i', bundle, timeout=100)
    bundle.unlink()
    new = run('docker', 'image', 'inspect', '--format', '{{.Id}}', 'wut-cloud-host:' + target)
    old = json.loads(run('docker', 'inspect', run(*COMPOSE, 'ps', '-q', 'host')))[0]
    routing = {k:v for k,v in (item.split('=', 1) for item in old['Config']['Env'])
               if k in ('WUT_DIRECT_ORIGIN', 'WUT_PLAYER_ORIGINS')}
    routing['WUT_DIRECT_HOST'] = routing['WUT_DIRECT_ORIGIN'][len('https://'):]
    if wanted() != nonce or not json.loads(command('health')).get('enabled'):
        raise ValueError('Consent expired')
    os.environ.update(routing)
    prebuilt = any(m['Destination'].startswith('/opt/wut/desktop/') for m in old['Mounts'])
    run('docker', 'tag', old['Image'], 'wut-direct-recovery:previous')
    remember(dict(old=old['Image'], prebuilt=prebuilt, routing=routing))
    try:
        activate(new)
    except Exception:
        recover()
        return 'restored'
    PENDING.unlink()
    return 'installed'


def main():
    if PENDING.exists():
        recover()
    nonce = wanted()
    if nonce is None:
        return
    try:
        status = update(nonce)
    except Exception:
        command('finish', nonce + ':failed')
        raise
    command('finish', nonce + ':' + status)


if __name__ == '__main__':
    main()
