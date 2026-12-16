"""Reopen each signed build and each wire package independently. Emit measurements only."""
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile
from abi_packages import contents, compare
from lean_pack import ABIS, NATIVE, PACKAGE, TOOLS, check_apk, command, digest


def require(condition, message):
    if not condition:
        raise ValueError(message)


def inspect(root, stable):
    cert = root/"keys/trial.crt"
    signer = hashlib.sha256(command("openssl", "x509", "-in", cert, "-outform", "DER")).hexdigest()
    report = {"signer": signer, "package": PACKAGE, "apk": {}, "modules": {}}
    for variant, code in (("control", 16), ("core", 17), ("full", 18)):
        base = contents(root/variant/"universal.apk")
        table = report["apk"][variant] = {}
        for abi in ("universal", *ABIS):
            apk = root/variant/(abi+".apk")
            check_apk(apk, signer, code)
            manifest = command(TOOLS/"aapt", "dump", "xmltree", apk, "AndroidManifest.xml")
            require(b"dev.wut.browser.leantrial.files" in manifest, "FileProvider collision")
            require((b"delivery.InstallResult" in manifest) == (variant == "core"), "Unexpected receiver")
            if abi != "universal":
                compare(base, apk, abi)
            table[abi] = dict(bytes=apk.stat().st_size, sha256=digest(apk))
        count = sum(n.endswith("/"+NATIVE) for n in base)
        require(count == (0 if variant == "core" else 4), "Unexpected native library count")

    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)
        key = path/"key.pem"
        key.write_bytes(command("openssl", "x509", "-in", cert, "-pubkey", "-noout"))
        for abi in (*ABIS, "universal"):
            kind = "full" if abi == "universal" else "video"
            name = f"{kind}-17-{abi}"
            receipt = root/"origin"/(name+".json")
            wire = root/"origin"/(name+".apk.gz")
            envelope = json.loads(receipt.read_bytes())
            sig = path/"sig"
            sig.write_bytes(base64.b64decode(envelope["signature"], validate=True))
            raw = base64.b64decode(envelope["payload"], validate=True)
            verify = ("openssl", "dgst", "-sha256", "-verify", key, "-signature", sig)
            command(*verify, data=raw)
            require(subprocess.run(verify, input=raw+b" ", capture_output=True).returncode == 1,
                    "Modified metadata accepted")
            apk = path/"payload.apk"
            apk.write_bytes(gzip.decompress(wire.read_bytes()))
            expected = dict(format="wut-lean-1", package=PACKAGE, signer=signer,
                            versionCode=17, abi=abi, kind=kind, size=wire.stat().st_size,
                            sha256=digest(wire), apkSize=apk.stat().st_size, apkSha256=digest(apk))
            require(json.loads(raw) == expected, "Wrong signature scope or archive")
            check_apk(apk, signer, 18 if kind == "full" else 17, split=kind == "video")
            metrics = report["modules"][name] = dict(receiptBytes=receipt.stat().st_size,
                    wireBytes=expected["size"], apkBytes=expected["apkSize"], sha256=expected["apkSha256"])
            if kind == "full":
                require(digest(apk) == report["apk"]["full"][abi]["sha256"], "Incorrect recovery APK")
                continue
            native = f"lib/{abi}/{NATIVE}"
            entries = contents(apk)
            require(set(entries) <= {native, "AndroidManifest.xml", "resources.arsc"}, "Unexpected split content")
            for source in (root/"control/universal.apk", root/"full/universal.apk", stable):
                if source:
                    with zipfile.ZipFile(source) as z:
                        require(hashlib.sha256(z.read(native)).digest() == entries[native], "Changed WebRTC")
            metrics["nativeSha256"] = entries[native].hex()
        if stable:
            report["stableComparisonApkSha256"] = digest(stable)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--stable", type=Path)
    args = parser.parse_args()
    print(json.dumps(inspect(args.directory, args.stable), indent=2))
