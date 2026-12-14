"""Production is promoted from a reviewed public release. Never fall back to a source build."""
from pathlib import Path
import hashlib
import io
import json
import re
import subprocess
import zipfile

root = Path(__file__).resolve().parents[1]
pin = json.loads((root.parent / "production-web.json").read_text())
tag, name = pin["release"], pin["archive"]
if not re.fullmatch(r"v\d+\.\d+\.\d+", tag) or not re.fullmatch(r"wut-web-\d+\.\d+\.\d+-static\.zip", name):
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
print("Serving verified release", tag, name, pin["digest"])
