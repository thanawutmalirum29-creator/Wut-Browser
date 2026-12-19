"""Exercise real receipt verification and recovery without touching a running Host."""
from pathlib import Path
import base64
import hashlib
import importlib.util
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from abi_packages import ABIS, compare, contents
import zipfile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("maintenance", ROOT / "cloud/deploy/update_host.py")
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


class DeliveryTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)

    def test_same_production_key_for_every_client(self):
        key = (ROOT / "cloud/deploy/release.pub").read_text()
        self.assertEqual(key, (ROOT / "web/public/wut-release.pub").read_text())
        for name in ("app/src/main/java/dev/wut/browser/update/StreamProfile.kt", "web/src/update-center.ts"):
            self.assertIn("".join(key.splitlines()[1:-1]), (ROOT / name).read_text())

    def test_only_the_pinned_key_and_unmodified_receipt_verify(self):
        private, public = self.path / "test.key", self.path / "test.pub"
        subprocess.run(["openssl", "genrsa", "-out", private, "2048"], check=True, capture_output=True)
        subprocess.run(["openssl", "rsa", "-in", private, "-pubout", "-out", public], check=True, capture_output=True)
        data = dict(format="wut-delivery-v1", version="0.4.0", imageSize=2000000, imageSha256="b"*64)
        payload = json.dumps(data).encode()
        sig = subprocess.check_output(["openssl", "dgst", "-sha256", "-sign", private], input=payload)
        receipt = self.path / "test.json"
        for content, valid in ((payload, True), (payload.replace(b"0.4.0", b"0.6.0"), False)):
            receipt.write_text(json.dumps(dict(payload=base64.b64encode(content).decode(),
                                               signature=base64.b64encode(sig).decode())))
            if valid:
                self.assertEqual(host.verified(receipt, public), data)
            with self.assertRaises(subprocess.CalledProcessError):
                host.verified(receipt, host.PIN if valid else public)

    def test_failure_restores_previous_host_without_changing_the_volume(self):
        bundle = b'x'*1200000
        digest = hashlib.sha256(bundle).hexdigest()
        old, new = 'sha256:'+'b'*64, 'sha256:'+'c'*64
        receipt = dict(version="0.6.0", imageSha256=digest, imageSize=len(bundle))
        info = {"Image":old, "Config":{"Env":["WUT_DIRECT_ORIGIN=https://wut.example.test", "PRIVATE=excluded"]},
                "Mounts":[{"Destination":"/opt/wut/desktop/public/direct.mjs"}]}
        def fake(*args, **kwargs):
            if args[-1] == 'require("./public/package.json").version':
                return '0.4.3'
            if 'health' in args:
                return '{"enabled":true}'
            if args[:2] == ('docker', 'inspect'):
                return json.dumps([info])
            if args[:3] == ('docker', 'image', 'inspect'):
                return new
            return 'ok'
        pending = self.path / 'pending.json'
        def activate(image, prebuilt=False):
            self.assertNotIn('PRIVATE', pending.read_text())
            if image == new:
                raise RuntimeError('unhealthy')
            self.assertTrue(prebuilt)
        with patch.object(host, 'ROOT', self.path), patch.object(host, 'PENDING', pending), \
             patch.object(host, 'run', side_effect=fake) as run, patch.object(host, 'fetch'), \
             patch.object(host, 'verified', return_value=receipt), patch.object(host, 'wanted', return_value='nonce'), \
             patch.object(host, 'activate', side_effect=activate) as switch, patch.dict(host.os.environ):
            file = self.path / ('host-'+digest+'.tar.gz')
            file.write_bytes(b'z'*len(bundle))
            with self.assertRaises(ValueError):
                host.update('nonce')
            self.assertFalse(any('load' in call.args for call in run.call_args_list))
            file.write_bytes(bundle)
            self.assertEqual(host.update('nonce'), 'restored')
            self.assertEqual([call.args[0] for call in switch.call_args_list], [new, old])
            self.assertFalse(pending.exists())
            receipt["version"] = "0.3.9"
            self.assertEqual(host.update('nonce'), 'current')

    def test_slices_preserve_code_resources_and_selected_native_libraries(self):
        def apk(names):
            file = self.path / 'test.apk'
            with zipfile.ZipFile(file, 'w') as archive:
                for name in names:
                    archive.writestr(name, name.encode())
            return file
        shared = ['classes.dex', 'AndroidManifest.xml', 'assets/cloud/unified.js']
        libs = {abi: [f'lib/{abi}/liblkjingle_peerconnection_so.so'] for abi in ABIS}
        for abi in ABIS:
            if abi != "x86":
                libs[abi] += [f'lib/{abi}/libxul.so', f'lib/{abi}/libmozglue.so']
        all_libs = [file for files in libs.values() for file in files]
        gecko = ['assets/omni.ja']
        base = contents(apk(shared + gecko + all_libs))
        for abi in ABIS:
            selected = shared + libs[abi] + ([] if abi == "x86" else gecko)
            compare(base, apk(selected), abi)
            for invalid in (selected[1:], shared + all_libs, shared + libs[abi][1:] + gecko,
                            shared + libs[abi] + (gecko if abi == "x86" else [])):
                with self.subTest(abi=abi, files=invalid), self.assertRaises(SystemExit):
                    compare(base, apk(invalid), abi)
