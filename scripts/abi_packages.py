"""Gate the four smaller Android downloads against the tested universal APK."""
import hashlib
from importlib import import_module
from pathlib import Path
import subprocess
import sys
import zipfile

from android_versions import VERSION, CODE

android = import_module("verify-release-version")
ABIS = ("arm64-v8a", "armeabi-v7a", "x86", "x86_64")


def contents(path):
    with zipfile.ZipFile(path) as apk:
        android.require(len(apk.namelist()) == len(set(apk.namelist())), "Duplicate APK archive entries")
        return {name: hashlib.sha256(apk.read(name)).digest() for name in apk.namelist()
                if not (name.startswith("META-INF/") and name.endswith((".MF", ".SF", ".RSA", ".EC")))}


def compare(base, path, abi):
    expected = {name: value for name, value in base.items()
                if not name.startswith("lib/") or name.startswith(f"lib/{abi}/")}
    # The GeckoView artifact omits 32-bit x86. Keep the WebRTC library on every chip.
    android.require(f"lib/{abi}/liblkjingle_peerconnection_so.so" in expected, f"Missing WebRTC for {abi}")
    for library in ("libxul.so", "libmozglue.so"):
        android.require((f"lib/{abi}/{library}" in expected) == (abi != "x86"), f"Unexpected {library} for {abi}")
    android.require("assets/omni.ja" in expected, "Universal Gecko payload missing")
    if abi == "x86":
        del expected["assets/omni.ja"]
    android.require(path.stat().st_size <= 150 * 1024**2 and contents(path) == expected,
                    f"Unexpected contents for {abi}")


def main(tools, checkpoint):
    sys.path.insert(0, "cloud/deploy")
    from update_host import verified
    receipt = verified(Path("distribution/wut-update.json"))
    image = Path(f"distribution/wut-cloud-host-{VERSION}.docker.tar.gz")
    with image.open("rb") as data:
        android.require(receipt["version"] == VERSION and receipt["imageSize"] == image.stat().st_size
                        and hashlib.file_digest(data, "sha256").hexdigest() == receipt["imageSha256"],
                        "Signed host export mismatch")
    destination = checkpoint / "distribution"
    base = contents(destination / f"wut-browser-{VERSION}.apk")
    for abi in ABIS:
        path = checkpoint / "abis" / (abi + ".apk")
        info = android.inspect_apk(path, tools)
        android.require((info["versionName"], info["versionCode"]) == (VERSION, CODE), "ABI version mismatch")
        subprocess.run([tools / "zipalign", "-c", "-P", "16", "4", path], check=True)
        compare(base, path, abi)
        # Older clients only understand one .apk asset. Preserve that invariant.
        name = f"wut-browser-{VERSION}-{abi}.apk"
        with zipfile.ZipFile(destination / (name + ".zip"), "x") as out:
            out.writestr(zipfile.ZipInfo(name), path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
