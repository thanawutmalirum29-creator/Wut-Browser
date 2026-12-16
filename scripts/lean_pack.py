"""Package installer-only native splits from the exact signed full APK. Trial keys only."""
import argparse
import base64
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

PACKAGE = "dev.wut.browser.leantrial"
ABIS = ("arm64-v8a", "armeabi-v7a", "x86", "x86_64")
SPLIT = "config.wutvideo"
NATIVE = "libjingle_peerconnection_so.so"
SDK = Path(os.environ["ANDROID_HOME"])
TOOLS = SDK / "build-tools/36.0.0"


def digest(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def command(*args, data=None):
    return subprocess.check_output(args, input=data)


def check_apk(path, cert, code, split=False):
    output = command(TOOLS/"apksigner", "verify", "--print-certs", path).decode()
    signers = [line.split(": ")[-1] for line in output.splitlines() if "certificate SHA-256 digest:" in line]
    if signers != [cert]:
        raise ValueError("Unexpected trial signer")
    line = command(TOOLS/"aapt", "dump", "badging", path).decode().splitlines()[0]
    if f"name='{PACKAGE}' versionCode='{code}'" not in line or (f"split='{SPLIT}'" in line) != split:
        raise ValueError(line)
    command(TOOLS/"zipalign", "-c", "-P", "16", "4", path)


def verify_jni(z):
    # Verify the actual method in the class, not just a string constant in DEX.
    current = method = b""
    found = set()
    with subprocess.Popen([TOOLS/"dexdump", z.filename], stdout=subprocess.PIPE) as proc:
        for line in proc.stdout:
            if line.startswith(b"  Class descriptor"):
                current = line.split(b"'")[1]
                method = b""
                if current == b"Lorg/webrtc/PeerConnectionFactory;":
                    found.add("factory")
            elif current == b"Lorg/jni_zero/JniZero;":
                if line.startswith(b"      name "):
                    method = line.split(b"'")[1]
                if line.startswith(b"      type ") and method == b"init" and b"'()[Ljava/lang/Object;'" in line:
                    found.add("init")
        if proc.wait() or found != {"init", "factory"}:
            raise ValueError(f"Missing WebRTC bootstrap in {z.filename}: {found}")


def sign(source, target, keys):
    with tempfile.TemporaryDirectory() as tmp:
        aligned = Path(tmp)/"aligned.apk"
        command(TOOLS/"zipalign", "-P", "16", "4", source, aligned)
        command(TOOLS/"apksigner", "sign", "--key", keys/"trial.pk8", "--cert", keys/"trial.crt",
                "--v4-signing-enabled", "false", "--out", target, aligned)


def publish(directory, abi, kind, code, apk, keys, cert):
    name = f"{kind}-{code}-{abi}"
    archive = directory / (name+".apk.gz")
    with archive.open("wb") as dest, gzip.GzipFile(fileobj=dest, mode="wb", mtime=0, compresslevel=6) as gz:
        gz.write(apk.read_bytes())
    body = dict(format="wut-lean-1", package=PACKAGE, signer=cert, versionCode=code, abi=abi, kind=kind,
                size=archive.stat().st_size, sha256=digest(archive), apkSize=apk.stat().st_size, apkSha256=digest(apk))
    raw = json.dumps(body, sort_keys=True, separators=(",", ":")).encode()
    signature = command("openssl", "dgst", "-sha256", "-sign", keys/"trial.key", data=raw)
    (directory/(name+".json")).write_text(json.dumps({
        "payload": base64.b64encode(raw).decode(), "signature": base64.b64encode(signature).decode()}))
    print(json.dumps(body))


def pack(full, core, keys, out, code, abis):
    cert = hashlib.sha256(command("openssl", "x509", "-in", keys/"trial.crt", "-outform", "DER")).hexdigest()
    if cert == "ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71":
        raise ValueError("Never use the production identity in this lab")
    check_apk(core, cert, code)
    check_apk(full, cert, code+1)
    out.mkdir(exist_ok=True, parents=True)
    with zipfile.ZipFile(core) as base, zipfile.ZipFile(full) as bundle:
        verify_jni(base)
        verify_jni(bundle)
        if any(n.endswith("/"+NATIVE) for n in base.namelist()):
            raise ValueError("Native module found in Core")
        for abi in abis:
            native = f"lib/{abi}/{NATIVE}"
            with tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp)
                manifest = folder/"AndroidManifest.xml"
                manifest.write_text(f"""<manifest xmlns:android="http://schemas.android.com/apk/res/android"
                    package="{PACKAGE}" android:versionCode="{code}" split="{SPLIT}">
                    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="36"/>
                    <application android:hasCode="false" android:extractNativeLibs="false"/>
                </manifest>""")
                raw = folder/"split.apk"
                command(TOOLS/"aapt2", "link", "-I", SDK/"platforms/android-36/android.jar",
                        "--manifest", manifest, "-o", raw)
                with zipfile.ZipFile(raw, "a") as z:
                    z.writestr(zipfile.ZipInfo(native), bundle.read(native), compress_type=zipfile.ZIP_STORED)
                signed = folder/"signed.apk"
                sign(raw, signed, keys)
                check_apk(signed, cert, code, split=True)
                with zipfile.ZipFile(signed) as z:
                    if z.read(native) != bundle.read(native) or any(n.endswith(".dex") for n in z.namelist()):
                        raise ValueError("Split must contain only the original native module")
                publish(out, abi, "video", code, signed, keys, cert)
        publish(out, "universal", "full", code, full, keys, cert)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for argument in ("full", "core", "keys", "output"):
        parser.add_argument(argument, type=Path)
    parser.add_argument("--code", type=int, default=17)
    parser.add_argument("--abi", choices=ABIS, action="append")
    args = parser.parse_args()
    pack(args.full, args.core, args.keys, args.output, args.code, args.abi or ABIS)
