"""Bundle only the previously released, pinned app shell. Never execute its code while packaging."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def sri(data):
    return "sha256-" + base64.b64encode(hashlib.sha256(data).digest()).decode()


def pack(root):
    pin = json.loads((root / "production-web.json").read_text())
    tag, name = pin["release"], pin["archive"]
    version = re.fullmatch(r"wut-web-(\d+\.\d+\.\d+)-static\.zip", name)
    if not re.fullmatch(r"v\d+\.\d+\.\d+", tag) or not version:
        raise ValueError("Unrecognized stable release")
    path = os.environ.get("WUT_STABLE_ARCHIVE")
    url = f"https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/{tag}/{name}"
    raw = Path(path).read_bytes() if path else subprocess.check_output([
        "curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
        "--proto-redir", "=https", "--retry", "3", "--max-time", "90", url])
    if "sha256:" + sha(raw) != pin["digest"]:
        raise ValueError("Stable archive integrity failed")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if len(archive.namelist()) != len(set(archive.namelist())):
            raise ValueError("Duplicate archive entry")
        manifest = json.loads(archive.read("shell-manifest.json"))
        if manifest.get("schema") != 1 or manifest.get("base") != "/" or not re.fullmatch("[a-f0-9]{24}",manifest["build"]):
            raise ValueError("Incompatible shell")
        files = {}
        for asset in manifest["assets"]:
            key = asset["path"]
            if (not re.fullmatch(r"/[A-Za-z0-9_./-]*", key) or ".." in key or "//" in key
                    or key in files or key in ("/sw.js", "/shell-manifest.json")):
                raise ValueError("Unsafe route")
            data = archive.read(key[1:] + ("index.html" if key.endswith("/") else ""))
            if sri(data) != asset["integrity"]:
                raise ValueError("Stable asset integrity failed")
            files[key] = data
    # Keep all released app scripts byte-identical. The independent launcher
    # provides a way back even for releases which predate Update Center.
    launcher = b'<script defer src="/update-center.js"></script>'
    if files["/"].count(b"</head>") != 1:
        raise ValueError("Unrecognized entry")
    if b'/update-center.js' not in files["/"]:
        files["/"] = files["/"].replace(b"</head>", launcher + b"</head>")
    files["/update-center.js"] = (root / "public/update-center.js").read_bytes()
    manifest["assets"] = [dict(path=k,integrity=sri(v)) for k,v in sorted(files.items())]
    manifest["build"] = sha(json.dumps(manifest["assets"], sort_keys=True).encode())[:24]
    files["/shell-manifest.json"] = json.dumps(manifest, separators=(",", ":")).encode()
    body = json.dumps({k:base64.b64encode(v).decode() for k,v in sorted(files.items())}, separators=(",", ":")).encode()
    folder = root / "dist/channels"
    folder.mkdir(exist_ok=True)
    name = sha(body) + ".json"
    (folder / name).write_bytes(body)
    # Describe only reviewed release capabilities. A future pin with unknown
    # pairings remains installable but cannot claim compatible Host protocols.
    protocols = ["WUT1"] if pin["digest"] == "sha256:9d3f6dc01d92bcfe86620f34831abe3e35b39586a9b827276dac1de1246dbcd4" else []
    return dict(version=version[1], schema=1, protocols=protocols, build=manifest["build"], path="/channels/"+name, sha256=sha(body),
                assets=[dict(path=k,integrity=sri(v)) for k,v in sorted(files.items())])


if __name__ == "__main__":
    print(json.dumps(pack(Path(__file__).resolve().parents[1]), separators=(",", ":")))
