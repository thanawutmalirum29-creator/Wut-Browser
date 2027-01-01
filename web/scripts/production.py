"""Production is promoted from a reviewed public release. Never fall back to a source build."""
from pathlib import Path
import hashlib
import io
import json
import re
import subprocess
import zipfile

root = Path(__file__).resolve().parents[1]
pin = json.loads((root / "production-web.json").read_text())
tag, name = pin["release"], pin["archive"]
if not re.fullmatch(r"v\d+\.\d+\.\d+", tag) or name != f"wut-web-{tag[1:]}-static.zip":
    raise ValueError("Expected a production release and Web archive")
url = f"https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/{tag}/{name}"
raw = subprocess.check_output(["curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
                               "--proto-redir", "=https", "--retry", "3", "--max-time", "90", url])
if "sha256:" + hashlib.sha256(raw).hexdigest() != pin["digest"]:
    raise ValueError("Web archive digest mismatch")
out = root / "dist"
out.mkdir(exist_ok=True)
if any(out.iterdir()):
    raise ValueError("Refusing to mix production and preview assets")
with zipfile.ZipFile(io.BytesIO(raw)) as archive:
    if not {"index.html", "sw.js", "_headers", "shell-manifest.json"}.issubset(archive.namelist()):
        raise ValueError("Incomplete Web release")
    for entry in archive.infolist():
        path = Path(entry.filename)
        if path.is_absolute() or ".." in path.parts or "\\" in entry.filename:
            raise ValueError("Invalid entry")
    archive.extractall(out)
# Detached, signed data can advance without replacing the installed shell.
if tuple(map(int, tag[1:].split("."))) >= (0, 4, 0):
    receipt = subprocess.check_output(["curl", "--fail", "--silent", "--show-error", "--location",
        "--proto", "=https", "--proto-redir", "=https", "--retry", "3", "--max-filesize", "32768",
        "--max-time", "60", url.rsplit("/", 1)[0] + "/wut-update.json"])
    import base64
    import tempfile
    envelope = json.loads(receipt)
    payload = base64.b64decode(envelope["payload"], validate=True)
    with tempfile.NamedTemporaryFile() as sig:
        sig.write(base64.b64decode(envelope["signature"], validate=True))
        sig.flush()
        subprocess.run(["openssl", "dgst", "-sha256", "-verify", root / "public/wut-release.pub",
                        "-signature", sig.name], input=payload, check=True)
    delivery_tag = pin.get("deliveryRelease", tag)
    if not re.fullmatch(r"v\d+\.\d+\.\d+", delivery_tag) or tuple(map(int, delivery_tag[1:].split("."))) > tuple(map(int, tag[1:].split("."))):
        raise ValueError("Invalid delivery release")
    if json.loads(payload)["version"] != delivery_tag[1:] or json.loads(payload)["format"] != "wut-delivery-v1":
        raise ValueError("Wrong delivery receipt")
    (out / "wut-update.json").write_bytes(receipt)
print("Serving verified release", tag, name, pin["digest"])
