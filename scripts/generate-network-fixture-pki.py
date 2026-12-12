#!/usr/bin/env python3
"""Generate disposable loopback TLS fixtures, never a signing key or production CA.

Keys live only below app/build and only server leaf keys enter the androidTest APK.
The CA's public certificate enters an explicitly opted-in debug APK. Validity is
two days to cover a CI job and a rerun; an hour of remaining validity is required.
Existing valid output is reused so a same-job APK update keeps the same trust root.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def run(*args):
    return subprocess.run(["openssl", *map(str, args)], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout


def main():
    out = Path(sys.argv[1]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    assets = out / "testAssets/network-fixtures"
    ca_resource = out / "debugRes/raw/wut_network_fixture_ca.pem"
    expected = [ca_resource, assets / "trusted-chain.pem", assets / "trusted-key.der",
                assets / "untrusted-chain.pem", assets / "untrusted-key.der", assets / "provenance.json"]
    if all(path.is_file() for path in expected):
        try:
            for path in (ca_resource, assets / "trusted-chain.pem", assets / "untrusted-chain.pem"):
                run("x509", "-in", path, "-checkend", "3600", "-noout")
            run("verify", "-CAfile", ca_resource, assets / "trusted-chain.pem")
            print("Reusing valid, loopback-scoped test TLS fixtures.")
            return
        except subprocess.CalledProcessError:
            pass
    assets.mkdir(parents=True, exist_ok=True)
    ca_resource.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="wut-fixture-pki-", dir=out) as temporary:
        work = Path(temporary)
        os.chmod(work, 0o700)
        extensions = work / "leaf.ext"
        extensions.write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n")
        fingerprints = {}
        for label in ("trusted", "untrusted"):
            ca_key, ca_cert = work / f"{label}-ca.key", work / f"{label}-ca.pem"
            leaf_key, leaf_csr, leaf_cert = (work / f"{label}.{suffix}" for suffix in ("key", "csr", "pem"))
            run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "2",
                "-subj", f"/CN=Wut disposable {label} loopback test CA", "-keyout", ca_key, "-out", ca_cert,
                "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign")
            run("req", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-subj", "/CN=localhost",
                "-keyout", leaf_key, "-out", leaf_csr)
            run("x509", "-req", "-in", leaf_csr, "-CA", ca_cert, "-CAkey", ca_key,
                "-CAcreateserial", "-days", "2", "-sha256", "-extfile", extensions, "-out", leaf_cert)
            run("pkcs8", "-topk8", "-nocrypt", "-in", leaf_key, "-outform", "DER", "-out", assets / f"{label}-key.der")
            (assets / f"{label}-chain.pem").write_bytes(leaf_cert.read_bytes() + ca_cert.read_bytes())
            fingerprints[label] = hashlib.sha256(run("x509", "-in", ca_cert, "-outform", "DER")).hexdigest()
            if label == "trusted":
                shutil.copyfile(ca_cert, ca_resource)
            os.chmod(assets / f"{label}-key.der", 0o600)
        (assets / "provenance.json").write_text(json.dumps({
            "scope": "Disposable test PKI; trust limited to localhost/127.0.0.1 in opted-in debug only",
            "validityDays": 2, "reuseRequiresRemainingSeconds": 3600,
            "caSha256": fingerprints, "privateCaKeysRetained": False,
        }, indent=2))
    print("Generated short-lived loopback-only test TLS fixtures; no production trust changed.")


if __name__ == "__main__":
    main()
