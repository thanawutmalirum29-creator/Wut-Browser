"""Offline module-linking proof, not Docker/TLS/runtime qualification."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile

repo = Path(sys.argv[1]).resolve()
label = sys.argv[2]
evidence = Path(__file__).resolve().parent
baseline = "fb8f8933b8445ac08cd86afd3d55b5c1fe8c37fd"
dependencies = Path("/workspace/scratch/7b31a3e72acd/Wut-Browser-desktop-capture-lifetime")

def git(*args):
    return subprocess.check_output(["git", *args], cwd=repo)

def digest(data):
    return hashlib.sha256(data).hexdigest()

source_paths = ["cloud/compose.prebuilt.yaml", "scripts/test_direct_install.py",
                "desktop/host/browser.mjs", "desktop/host/capture-lifetime.mjs"]
receipt = {
    "candidateBase": git("rev-parse", "HEAD").decode().strip(),
    "baselineSource": baseline,
    "image": "wut-direct-runtime:80297ec79df3",
    "imageExecution": False,
    "networkUsed": False,
    "scope": "Exact pinned-source host-files layout plus actual read-only overlay table; existing dependency versions match the pinned release. Node imports only, no Host startup or Chromium.",
    "sourceSha256": {p: digest((repo / p).read_bytes()) for p in source_paths},
    "harnessSha256": digest(Path(__file__).read_bytes()),
}
for package in ("desktop", "cloud/public"):
    old = json.loads(git("show", f"{baseline}:{package}/package-lock.json"))
    current = json.loads((repo / package / "package-lock.json").read_bytes())
    old["version"] = current["version"]
    old["packages"][""]["version"] = current["packages"][""]["version"]
    assert old == current, "Pinned runtime dependencies changed"
receipt["pinnedDependencyRecordsMatch"] = True

with tempfile.TemporaryDirectory(prefix="prebuilt-layout-", dir=evidence) as temp:
    root = Path(temp)
    files = {}

    def copy_original(source, target):
        data = git("show", f"{baseline}:{source}")
        path = root / target
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        files[target] = dict(source=source, sha256=digest(data))

    # These are the host-files stage's exact source COPY groups at v0.2.0.
    for source_dir, target_dir in (("desktop/host", "host"), ("cloud/public", "public")):
        paths = git("ls-tree", "--name-only", baseline, source_dir + "/").decode().splitlines()
        for source in paths:
            if Path(source).suffix == ".mjs":
                copy_original(source, target_dir + "/" + Path(source).name)
    for source, target in (
        ("cloud/control.mjs", "host/vendor/control.mjs"),
        ("cloud/runtime.mjs", "host/vendor/runtime.mjs"),
        ("cloud/public/protocol.mjs", "host/vendor/protocol.mjs"),
        ("desktop/package.json", "package.json"),
        ("cloud/public/package.json", "public/package.json"),
    ):
        copy_original(source, target)
    receipt["baselineFiles"] = files
    assert not (root / "host/capture-lifetime.mjs").exists()

    overlay = (repo / "cloud/compose.prebuilt.yaml").read_text()
    mounts = re.findall(r"^      - (.*?):(/opt/wut/desktop/.*?):ro$", overlay, re.M)
    receipt["mounts"] = []
    for source, dest in mounts:
        relative = dest.removeprefix("/opt/wut/desktop/")
        target = root / relative
        assert target.resolve().is_relative_to(root.resolve())
        target.parent.mkdir(parents=True, exist_ok=True)
        original = repo / "cloud" / source
        shutil.copyfile(original, target)
        receipt["mounts"].append(dict(source=source, target=relative, mode="ro",
                                      sha256=digest(target.read_bytes())))
    (root / "node_modules").symlink_to((dependencies / "desktop/node_modules").resolve(), target_is_directory=True)
    (root / "public/node_modules").symlink_to((dependencies / "cloud/public/node_modules").resolve(), target_is_directory=True)
    program = """
        const browser = await import(process.argv[1]);
        const host = await import(process.argv[2]);
        if (typeof browser.launchTab !== 'function' || typeof host.startHost !== 'function') throw Error('Missing exports');
        console.log(JSON.stringify({ status: 'linked', node: process.version, browser: true, host: true }));
    """
    result = subprocess.run(["node", "--input-type=module", "-e", program,
                             (root / "host/browser.mjs").as_uri(),
                             (root / "host/index.mjs").as_uri()],
                            cwd=root, capture_output=True, text=True, timeout=15)
    (evidence / f"{label}-link.stdout").write_text(result.stdout)
    (evidence / f"{label}-link.stderr").write_text(result.stderr)
    receipt["linkExitCode"] = result.returncode
    receipt["linkStdoutSha256"] = digest(result.stdout.encode())
    receipt["linkStderrSha256"] = digest(result.stderr.encode())
    receipt["missingCaptureModule"] = "ERR_MODULE_NOT_FOUND" in result.stderr and "capture-lifetime.mjs" in result.stderr
    receipt["linked"] = result.returncode == 0

result = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "scripts",
                         "-p", "test_direct_install.py", "-v"],
                        cwd=repo, capture_output=True, text=True, timeout=30)
log = result.stdout + result.stderr
(evidence / f"{label}-unit.log").write_text(log)
receipt["unitExitCode"] = result.returncode
receipt["unitLogSha256"] = digest(log.encode())
assert receipt["sourceSha256"] == {p: digest((repo / p).read_bytes()) for p in source_paths}
receipt["sourceUnchangedDuringRun"] = True
(evidence / f"{label}-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
print(json.dumps({k: receipt[k] for k in ("linkExitCode", "missingCaptureModule", "linked", "unitExitCode", "sourceUnchangedDuringRun")}))
