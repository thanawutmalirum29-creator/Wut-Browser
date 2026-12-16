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
    "arm64-v8a": "397ebea2b8e33111b96851a3f4ee2d9571ee561b3533d94708ef16cbfc8e8e06",
    "armeabi-v7a": "7cc991cbc213db5803913d9b4b2cf0a74c490bec7828689433347b8406a4f014",
    "x86": "eccaa8aed20ed2760aa62530f6a5da92fe16262b8d2fd5e5ad173a79143dbfb4",
    "x86_64": "2775fe1e0382a06fc0c8d4e488f1fa08b03b691b0dc91b6826d505d6a7a97b52",
}
VARIANTS = ("universal", *ABIS)
MANIFEST = "android-delta.json"
MAX_BYTES = 150 * 1024**2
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


def encode(old, new):
    check(0 < len(old) <= MAX_BYTES and 0 < len(new) <= MAX_BYTES, "Invalid APK size")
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


def reconstruct(old, patch, size):
    check(0 < size <= MAX_BYTES, "Invalid output size")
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
                f.write(encode(old, new))
        patch = path.read_bytes()
        check(reconstruct(old, patch, len(new)) == new, "Patch differs from signed APK")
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
