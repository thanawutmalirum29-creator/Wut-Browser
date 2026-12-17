"""Generate deltas between the exact published and newly signed APKs, without re-zipping either APK."""
import base64
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import zipfile

from android_versions import BASELINE_VERSION, BASELINE_CODE, BASELINE_SHA256, VERSION, CODE
from abi_packages import ABIS

PINNED_ZIPS = {
    "arm64-v8a": "04118f2eaa5dcba5cd839006720cd068da7fdc2a732e50eaa8a29fd7d9de7c4f",
    "armeabi-v7a": "a0160c57cc91b63665a95ee6813e4a2448125590a464530cdf230aae19ef524e",
    "x86": "c812575b3ec23d42ed49e31ed999b68f3e2ae055e0f875d15c2eed4d5d204997",
    "x86_64": "26e65560c621af43685dee372795d416897e06f14a18f118730bbdef0dd10ba3",
}
VARIANTS = ("universal", *ABIS)
MANIFEST = "android-delta.json"
MAX_BYTES = 150 * 1024**2
# The offline packager also sees the combined Gecko libraries. The installed updater
# still selects a device ZIP under its existing 150 MiB cap and can skip a large patch.
MAX_UNIVERSAL_BYTES = 320 * 1024**2
MAGIC = b"WUTD0001"
INT = struct.Struct(">i")
# Content-defined boundaries resynchronize after insertions, including shifts of ZIP entries.
ANCHOR = re.compile(rb"\xa7[\x80-\x9f]")


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def filename(abi):
    return f"wut-browser-{BASELINE_VERSION}-to-{VERSION}-{abi}.wdelta"


def baseline(folder, abi):
    base = "wut-browser-" + BASELINE_VERSION
    if abi == "universal":
        data = (folder / (base + ".apk")).read_bytes()
        check(sha(data) == BASELINE_SHA256, "Unexpected published APK")
        return data
    name = f"{base}-{abi}.apk"
    data = (folder / (name + ".zip")).read_bytes()
    check(sha(data) == PINNED_ZIPS[abi], f"Unexpected published archive for {abi}")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        check(z.namelist() == [name] and 0 < z.getinfo(name).file_size <= MAX_BYTES, "Invalid ABI ZIP")
        return z.read(name)


def chunks(data):
    start = 0
    while start < len(data):
        stop = min(start + 65536, len(data))
        anchor = ANCHOR.search(data, start + 512, stop)
        if anchor:
            stop = anchor.end()
        yield start, stop
        start = stop


def encode(old, new, *, universal=False):
    limit = MAX_UNIVERSAL_BYTES if universal else MAX_BYTES
    check(0 < len(old) <= limit and 0 < len(new) <= limit, "Invalid APK size")
    index = {memoryview(old)[a:b]: a for a, b in chunks(old)}
    commands = []
    for a, b in chunks(new):
        offset = index.get(memoryview(new)[a:b])
        # Merge adjacent literals or contiguous runs of source bytes.
        if commands and ((offset is None and commands[-1][0] is None) or
                         (offset is not None and commands[-1][0] is not None and
                          offset == commands[-1][0] + commands[-1][2] - commands[-1][1])):
            commands[-1][2] = b
        else:
            commands.append([offset, a, b])
    check(len(commands) <= 131072, "Too many patch instructions")
    out = io.BytesIO()
    with gzip.GzipFile(fileobj=out, mode="wb", compresslevel=6, mtime=0) as stream:
        stream.write(MAGIC)
        for offset, a, b in commands:
            if offset is None:
                stream.write(INT.pack(a - b))
                stream.write(new[a:b])
            else:
                stream.write(INT.pack(b - a))
                stream.write(INT.pack(offset))
    return out.getvalue()


def reconstruct(old, patch, size, *, universal=False):
    limit = MAX_UNIVERSAL_BYTES if universal else MAX_BYTES
    check(0 < size <= limit, "Invalid output size")
    output = bytearray()
    with gzip.GzipFile(fileobj=io.BytesIO(patch)) as stream:
        check(stream.read(len(MAGIC)) == MAGIC, "Unknown patch")
        for _ in range(131072):
            length, = INT.unpack(stream.read(4))
            check(0 < abs(length) <= size - len(output), "Invalid length")
            if length > 0:
                offset, = INT.unpack(stream.read(4))
                check(0 <= offset <= len(old) - length, "Invalid source range")
                output.extend(old[offset:offset + length])
            else:
                data = stream.read(-length)
                check(len(data) == -length, "Short literal")
                output.extend(data)
            if len(output) == size:
                check(not stream.read(1), "Unexpected trailing data")
                return output
    raise ValueError("Too many instructions")


def manifest(inputs, checkpoint, create):
    entries = []
    dist = checkpoint / "distribution"
    for abi in VARIANTS:
        old = baseline(inputs, abi)
        apk = dist / f"wut-browser-{VERSION}.apk" if abi == "universal" else checkpoint / "abis" / (abi + ".apk")
        new = apk.read_bytes()
        path = dist / filename(abi)
        if create:
            with path.open("xb") as f:
                f.write(encode(old, new, universal=abi == "universal"))
        patch = path.read_bytes()
        check(reconstruct(old, patch, len(new), universal=abi == "universal") == new, "Patch differs from signed APK")
        entries.append(dict(abi=abi, baseSha256=sha(old), targetSha256=sha(new), targetSize=len(new),
                            patchSha256=sha(patch), patchSize=len(patch)))
        print(abi, len(old), "->", len(new), "patch", len(patch))
    return dict(format="wut-apk-delta-v1", package="dev.wut.browser", version=VERSION, code=CODE,
                baseVersion=BASELINE_VERSION, baseCode=BASELINE_CODE, entries=entries)


def verify(inputs, checkpoint, key=Path("cloud/deploy/release.pub")):
    signed = json.loads((checkpoint / "distribution" / MANIFEST).read_text())
    payload = base64.b64decode(signed["payload"], validate=True)
    sig = checkpoint / "delta.sig"
    sig.write_bytes(base64.b64decode(signed["signature"], validate=True))
    subprocess.run(["openssl", "dgst", "-sha256", "-verify", key, "-signature", sig],
                   input=payload, check=True)
    check(json.loads(payload) == manifest(inputs, checkpoint, False), "Wrong signed patch metadata")


if __name__ == "__main__":
    inputs, checkpoint = Path("inputs/package"), Path("checkpoint")
    if sys.argv[1:] == ["build"]:
        body = manifest(inputs, checkpoint, True)
        Path("delta-payload.json").write_text(json.dumps(body, separators=(",", ":")))
    elif sys.argv[1:] == ["verify"]:
        verify(inputs, checkpoint)
    else:
        raise SystemExit("Expected build or verify")
