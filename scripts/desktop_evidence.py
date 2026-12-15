"""Desktop CI. Verify raw tests, runner, inputs and packages before reusing or signing."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

from android_versions import VERSION
from merge_evidence import DESKTOP, REPO, check, digest, git, inputs, verify_pr

WEB_ARCHIVE = f"wut-web-{VERSION}-static.zip"
SUFFIXES = {"linux": [".AppImage", ".deb"], "windows": ["-setup.exe", "-portable.exe"]}
UNIT_FILES = ("desktop/test/*.test.cjs", "desktop/supervisor/test/*.test.cjs",
              "desktop/supervisor/test/gateway.integration.cjs", "desktop/host/test/*.test.mjs")
CLOUD_FILES = ("cloud/public/test/*.test.mjs", "cloud/public/test/network-e2e.mjs", "cloud/controller/recovery.test.mjs")
SUITES = {"app": "isolation-navigation-recovery-and-reopen", "network": "cloud-profiles-input-navigation-failover-and-host",
          "installers": "installer-launch-and-isolation"}


def desktop_environment(platform, env):
    for tool in ("node", "npm", "java"):
        env[tool] = subprocess.check_output([shutil.which(tool), "--version"], text=True, timeout=20).splitlines()[0]
    browser = os.environ["WUT_CHROMIUM"]
    if platform == "windows":
        env["chrome"] = subprocess.check_output(
            ["pwsh", "-NoProfile", "-Command", "(Get-Item -LiteralPath $env:WUT_CHROMIUM).VersionInfo.ProductVersion"],
            text=True, timeout=20).strip()
    else:
        env["chrome"] = subprocess.check_output([browser, "--version"], text=True, timeout=20).strip()
    env["browser"] = browser
    validate_environment(platform, env)
    return env


def validate_environment(platform, env):
    check(env and all(env.get(k) for k in ("ImageOS", "ImageVersion", "browser", "chrome", "npm")) and
          env["RUNNER_OS"].lower() == platform and env["RUNNER_ARCH"] == "X64" and
          env["node"] == "v24.24.0" and "21.0.13" in env["java"], "Unexpected Desktop environment")


def validate_node(xml, patterns):
    """Match test names and files. A successful node process alone cannot authorize reuse."""
    root = ET.parse(xml).getroot()
    cases = list(root.iter("testcase"))
    check(cases and all(not list(c) for c in cases), f"Missing, skipped or failed Node tests in {xml}")
    rows = [(c.attrib["file"].replace("\\", "/"), c.attrib["name"]) for c in cases]
    check(len(set(rows)) == len(rows), "Duplicate test case")
    for pattern in patterns:
        files = list(Path(".").glob(pattern))
        check(files, f"No tests for {pattern}")
        for path in files:
            names = [name for file, name in rows if file == path.as_posix() or file.endswith("/" + path.as_posix())]
            expected = re.findall(r"""^test\(\s*['"]([^'"\n]+)['"]\s*,""", path.read_text(encoding="utf-8"), re.M)
            check(names and expected and set(expected).issubset(names), f"Incomplete test inventory for {path}")
    return len(cases)


def validate_cloud_host(folder, tested, tested_tree=None):
    check((folder / "source.txt").read_text().splitlines() == [tested, tested_tree or git("rev-parse", "HEAD^{tree}"), "v24.24.0"],
          "Wrong Cloud Host sources or Node version")
    tests = validate_node(folder / "cloud.xml", CLOUD_FILES)
    image = (folder / "image.txt").read_text().strip()
    check(re.fullmatch("sha256:[0-9a-f]{64}", image), "Missing tested image ID")
    check("Wut container smoke passed " + image in (folder / "container.log").read_text().splitlines(),
          "No healthy container smoke for this image")
    check((folder / "caddy.log").read_text().strip() == "Wut Direct Caddy provider loopback passed " + image,
          "Missing Direct Caddy HTTP and WebSocket probes for the tested image")
    frames = re.search(r"Chromium loopback TURN relay decoded 360p and 240p, suspended and resumed, frames: (\d+)",
                       (folder / "turn.log").read_text())
    check(frames and int(frames[1]) > 4, "Missing loopback TURN evidence")
    check((folder / "direct.log").read_text().strip() ==
          "Direct HTTPS/WSS loopback passed: Web pairing, reload, Auto, game frames, input, recovery, profiles and revocation",
          "Missing Direct browser and host integration evidence")
    return {"tests": tests, "image": image, "loopbackFrames": int(frames[1]), "directLoopback": "passed",
            "caddyLoopback": "passed"}


def launch_results(folder, suite, platform):
    records = [json.loads(s) for s in (folder / (suite + ".log")).read_text(encoding="utf-8").splitlines()
               if s.strip().startswith('{"status":')]
    check(len(records) == (2 if suite == "installers" else 1), f"Missing or duplicated {suite} launch")
    electron = json.loads(Path("desktop/package.json").read_text())["devDependencies"]["electron"]
    for result in records:
        check(result["status"] == "passed" and result["scope"] == SUITES[suite] and
              result["platform"] == ("linux" if platform == "linux" else "win32") and
              result["versions"]["electron"] == electron and result["versions"]["chrome"],
              f"Incorrect {platform} {suite} launch")
    if suite == "network":
        check(records[0]["recovery"] == "os-vault-reopen", "The system vault did not restore this tab")
    if suite == "installers":
        expected = ["wut-browser"] * 2 if platform == "linux" else ["Wut Browser.exe", f"wut-browser-{VERSION}-portable.exe"]
        check([r["executable"] for r in records] == expected, "Incorrect packaged launch")
    return records


def package_names(platform):
    return [f"wut-browser-{VERSION}{suffix}" for suffix in SUFFIXES[platform]]


def package_hashes(folder, platform):
    hashes = {}
    for name in package_names(platform):
        path = folder / name
        with path.open("rb") as f:
            magic = b"MZ" if name.endswith(".exe") else b"\x7fELF" if name.endswith(".AppImage") else b"!<arch>\n"
            check(f.read(len(magic)) == magic and path.stat().st_size >= 1_000_000, f"Bad installer {name}")
        hashes[name] = digest(path)
    if platform == "linux":
        path = folder / WEB_ARCHIVE
        with ZipFile(path) as web:
            check(web.testzip() is None and {"index.html", "_headers", "network/unified.js", "network/smart-network.js",
                  "manifest.webmanifest", "sw.js", "shell-manifest.json"}.issubset(web.namelist()),
                  "Incomplete static build")
            check(web.read("network/network.json") == Path("app/src/main/assets/cloud/network.json").read_bytes(),
                  "Static gateway drift")
        hashes[path.name] = digest(path)
    return hashes


def report(folder, platform, full):
    result = {"installers": launch_results(folder, "installers", platform), "sha256": package_hashes(folder, platform)}
    if full:
        result["tests"] = validate_node(folder / "desktop.xml", UNIT_FILES)
        check((folder / "app.log").read_text(encoding="utf-8").splitlines().count(
              "Owned restore fixture loaded visible + Keep running, then selected tab only") == 1,
              "Missing or duplicate lazy restore result")
        for key in ("app", "network"):
            result[key] = launch_results(folder, key, platform)
    return result


def record(platform):
    source = json.loads(Path("source.json").read_text())
    check(source["commit"] == git("rev-parse", "HEAD") and source["platform"] == platform and
          source["mode"] in ("test", "reuse") and source["inputs"] == inputs("ci", platform), "Desktop source drift")
    for directory in ("desktop", "web", "cloud", "cloud/public"):
        package = json.loads((Path(directory) / "package.json").read_text())
        lock = json.loads((Path(directory) / "package-lock.json").read_text())
        check(package["version"] == lock["version"] == lock["packages"][""]["version"] == VERSION,
              f"Unexpected release version in {directory}")
    folder = Path("evidence/desktop")
    for name in package_names(platform):
        shutil.copyfile(Path("desktop/dist") / name, folder / name)
    if platform == "linux":
        dist = Path("web/dist")
        with ZipFile(folder / WEB_ARCHIVE, "x", ZIP_DEFLATED) as web:
            for file in sorted(dist.rglob("*")):
                check(not file.is_symlink(), "Unexpected static symlink")
                if file.is_file():
                    web.write(file, file.relative_to(dist))
    result = report(folder, platform, source["mode"] == "test")
    (folder / "results.json").write_text(json.dumps({"source": source, "checks": result}, indent=2))


def verify_desktop(evidence, tested, platform, env, folder, *, full=True, tested_tree=None):
    validate_environment(platform, env)
    steps = ["Build Desktop packages", "Launch and verify both installers", "Validate Desktop results"]
    if full:
        steps.append("Exercise native tabs, host and failover")
    job = f"desktop-{platform}"
    evidence.require_steps(job, steps)
    evidence.download(job, folder)
    data = json.loads((folder / "results.json").read_text())
    source = data["source"]
    check(source["run"] == evidence.run["id"] and source["attempt"] == evidence.attempt and
          source["repository"] == REPO and source["commit"] == tested and source["workflow"] == "ci" and
          source["tree"] == (tested_tree or git("rev-parse", "HEAD^{tree}")) and source["platform"] == platform and
          source["environment"] == env and source["inputs"] == inputs("ci", platform) and
          source["mode"] == ("test" if full else "reuse"), "Wrong Desktop provenance")
    check(data["checks"] == report(folder, platform, full), "Desktop package or raw results changed")
    return data


def stage_release(main_run, main, output):
    """Only the reviewed main run supplies binaries. Never execute an artifact in the signing job."""
    check(main_run.run["event"] in ("push", "workflow_dispatch") and main_run.run["head_branch"] == "main"
          and main_run.run["head_sha"] == main, "Expected a main run")
    result = {}
    output.mkdir(parents=True, exist_ok=True)
    for platform in DESKTOP:
        # A retry on the other OS need not rebuild this one. Resolve one
        # successful job and keep its receipt and both installers together.
        owner = main_run.for_job(f"desktop-{platform}")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = owner.receipt(root / "main", platform)
            env = source["environment"]
            data = verify_desktop(owner, main, platform, env, root / "current", full=source["mode"] == "test")
            check(source == data["source"], "Desktop receipt changed")
            if source["mode"] == "reuse":
                check(main_run.run["event"] == "push" and source["before"] == git("rev-parse", "HEAD^1"),
                      "Invalid reuse request")
                pr, tested = verify_pr("ci", main, source["tree"], source["before"], env, root / "pr", platform)
                check(source["origin"] == [pr.run["id"], pr.attempt, tested], "Desktop run changed")
                # Keep the approved PR attempt pinned above, then check its
                # actual platform producer exactly as the main CI planner did.
                producer = pr.for_job(f"desktop-{platform}")
                data["reusedChecks"] = verify_desktop(producer, tested, platform, env, root / "tests")["checks"]
                check(source["artifacts"] == pr.downloaded, "Desktop evidence changed after reuse")
            for name, expected in data["checks"]["sha256"].items():
                dst = output / name
                check(not dst.exists(), "Duplicate release asset")
                shutil.copyfile(root / "current" / name, dst)
                check(digest(dst) == expected, "Staged installer changed")
            data["artifact"] = owner.downloaded[f"desktop-{platform}-{owner.attempt}"]
            result[platform] = data
    return result


if __name__ == "__main__":
    record(os.environ["WUT_DESKTOP"])
