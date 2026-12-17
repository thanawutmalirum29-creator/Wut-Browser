"""Same-run release checkpoints. Never accept an arbitrary artifact URL or run as a signing input."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from importlib import import_module
from xml.etree import ElementTree
from zipfile import ZipFile

from android_versions import BASELINE_CODE, BASELINE_SHA256, BASELINE_VERSION, CODE, VERSION
from merge_evidence import Evidence, REPO, api, check, check_carried, digest, git, one, related, verify_run
from release_assets import TAG, drafts_and_releases, inventory, verify_draft
from desktop_evidence import WEB_ARCHIVE
from cloud_evidence import require_release_measurements

# Every edge below also appears in release.yml. Only direct inputs need downloading.
NEEDS = {
    "source": (),
    "validate": ("source",),
    "build": ("source",),
    "package": ("source",),
    "sign": ("validate", "build", "package"),
    "upgrade": ("sign",),
    "assemble": ("validate", "build", "package", "sign", "upgrade"),
    "verify": ("assemble",),
    "publish": ("assemble", "verify"),
    "post": ("verify", "publish"),
}
PACKAGE_050 = os.environ.get("WUT_PACKAGE_050") == "yes"
if PACKAGE_050:
    NEEDS["assemble"] = ("validate", "build", "package", "sign")

OUTPUT = Path("checkpoint")
INPUT = Path("inputs")
DIST = Path("distribution")
APK = f"wut-browser-{VERSION}.apk"
BASELINE = f"wut-browser-{BASELINE_VERSION}.apk"


def read(file):
    return json.loads(file.read_bytes())


def write(file, value):
    file.write_text(json.dumps(value, sort_keys=True, indent=2) + "\n")


def files(folder):
    paths = list(folder.rglob("*"))
    check(not any(p.is_symlink() for p in paths), "Symlink in checkpoint")
    return {p.relative_to(folder).as_posix(): digest(p) for p in paths
            if p.is_file() and p != folder / "receipt.json"}


def context():
    env = os.environ
    if PACKAGE_050:
        from package_only import source
        source()
        check(env["GITHUB_EVENT_NAME"] == "workflow_run", "One-time packaging requires a main workflow run")
    check(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == "refs/heads/main"
          and env["RELEASE_TAG"] == TAG and env["RELEASE_CHANNEL"] == "stable"
          and git("rev-parse", "HEAD") == env["GITHUB_SHA"], "Wrong release source, tag or channel")
    check(re.fullmatch("[1-9][0-9]*", env["EVIDENCE_RUN_ID"]), "Invalid CI run ID")
    runner = {k: env[k] for k in ("ImageOS", "ImageVersion", "RUNNER_ARCH", "RUNNER_OS")}
    check(all(runner.values()), "Missing runner image identity")
    # Tree includes all dependency locks, workflow action pins and SDK/toolchain choices.
    return dict(repository=REPO, source=env["GITHUB_SHA"], tree=git("rev-parse", "HEAD^{tree}"),
                tag=TAG, channel=env["RELEASE_CHANNEL"], runner=runner,
                ci=int(env["EVIDENCE_RUN_ID"]), run=int(env["GITHUB_RUN_ID"]))


def ci_bindings():
    ci = read(DIST / "ci-evidence.json")
    check(ci["source"] == os.environ["GITHUB_SHA"] and ci["mainRunId"] == int(os.environ["EVIDENCE_RUN_ID"])
          and ci["releaseChannel"] == os.environ["RELEASE_CHANNEL"],
          "CI source, channel or run mismatch")
    require_release_measurements(ci)
    runs = related()
    check(any(row[0] == "web" and row[4] == "push" for row in runs), "Missing Web evidence")
    main = api(f"actions/runs/{ci['mainRunId']}")
    runs.append(["ci", ci["mainRunId"], ci["mainRunAttempt"], ci["source"], main["event"]])
    if ci["runId"] != ci["mainRunId"]:
        runs.append(["ci", ci["runId"], ci["runAttempt"], ci["testedSource"], "pull_request"])
    for receipt in ci["desktop"].values():
        if receipt["source"]["mode"] == "reuse":
            binding = ["ci", *receipt["source"]["origin"], "pull_request"]
            if binding not in runs:
                runs.append(binding)
    write(OUTPUT / "tested.json", runs)


def require_current(runs):
    check(runs, "Missing test provenance")
    for workflow, run_id, attempt, sha, event in runs:
        run = api(f"actions/runs/{run_id}")
        if event == "pull_request":
            # The Actions API reports the feature head. The receipt names
            # GitHub's tested merge commit. Re-check the binding at sign and
            # publish, without substituting the current tip of either branch.
            check(re.fullmatch("[a-f0-9]{40}", sha), "Invalid tested merge SHA")
            merge = api(f"git/commits/{sha}")
            check(merge["sha"] == sha and merge["tree"]["sha"] == git("rev-parse", "HEAD^{tree}")
                  and [p["sha"] for p in merge["parents"]] == [git("rev-parse", "HEAD^1"), run["head_sha"]],
                  "Tested PR merge no longer matches the release tree, base or head")
            sha = merge["parents"][1]["sha"]
        else:
            check(event in ("push", "workflow_dispatch") and run["head_branch"] == "main"
                  and sha == git("rev-parse", "HEAD"), "Not the current main CI source")
        verify_run(run, workflow, sha, event)
        check((run["id"], run["run_attempt"]) == (run_id, attempt), "CI attempt changed after validation")


def dependency_names(stage):
    result = set(NEEDS[stage])
    for parent in NEEDS[stage]:
        result.update(dependency_names(parent))
    return result


def checkpoint_origin(evidence, name, attempts):
    """Map carried GitHub jobs to the attempt that actually produced their immutable archive."""
    current = evidence.for_job(name)
    while current.attempt > 1:
        label = f"release-{name}-{current.attempt}"
        if any(item["name"] == label for item in current.artifacts):
            return current  # Validate this artifact even when it is expired or corrupt.
        # GitHub can copy a successful job into the retry with a new ID and
        # attempt number. The execution must predate this retry, with the same
        # steps, timestamps and runner as the preceding successful occurrence.
        def execution(record):
            return one((j for j in record.jobs if j["name"] == name), name)

        def attempt(number):
            if number not in attempts:
                run = api(f"actions/runs/{evidence.run['id']}/attempts/{number}")
                check(run["run_attempt"] == number and run["status"] == "completed"
                      and all(run[k] == evidence.run[k] for k in
                              ("id", "head_sha", "head_branch", "event", "path"))
                      and run["repository"]["id"] == run["head_repository"]["id"]
                      == evidence.run["repository"]["id"], "Wrong prior release attempt")
                attempts[number] = Evidence(run)
            return attempts[number]

        row = execution(current)
        start = attempt(current.attempt).run.get("run_started_at")
        previous = attempt(current.attempt - 1).for_job(name)
        check_carried(row, execution(previous), start)
        current = previous
    return current


def restore(stage, ctx, attempt):
    run = api(f"actions/runs/{ctx['run']}")
    check(run["id"] == ctx["run"] and run["run_attempt"] == attempt
          and run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
          and run["head_sha"] == ctx["source"] and run["head_branch"] == "main"
          and run["event"] in ("workflow_dispatch", "workflow_run")
          and run["path"] == ".github/workflows/release.yml", "Wrong release workflow or attempt")
    evidence = Evidence(run)
    # Bind every ancestor to its latest successful occurrence, even on a partial retry.
    # Matching the complete graph prevents combining an old upgrade with a new APK.
    origins, links, attempts = {}, {}, {attempt: evidence}
    for name in sorted(dependency_names(stage)):
        origin = checkpoint_origin(evidence, name, attempts)
        job = one((j for j in origin.jobs if j["name"] == name), name)
        artifact = origin.artifact(f"release-{name}")
        origins[name] = origin
        links[name] = dict(attempt=origin.attempt, job=job["id"], artifact=artifact["id"], digest=artifact["digest"])
    tested = None
    for name in NEEDS[stage]:
        path = INPUT / name
        origins[name].download(f"release-{name}", path)
        data = read(path / "receipt.json")
        check(data["stage"] == name and data["context"] == ctx and data["attempt"] == links[name]["attempt"]
              and data["parents"] == {k: links[k] for k in dependency_names(name)}
              and data["files"] == files(path), f"Stale or altered {name} checkpoint")
        if name == "validate" or "validate" in data["parents"]:
            check(data["tested"] and tested in (None, data["tested"]), "Inconsistent CI checkpoints")
            tested = data["tested"]
    if stage in ("sign", "publish"):
        require_current(tested)
    return links, tested


def prepare():
    stage, attempt = os.environ["GITHUB_JOB"], int(os.environ["GITHUB_RUN_ATTEMPT"])
    ctx = context()
    if stage not in ("publish", "post"):
        subprocess.run(["bash", "scripts/check-release-source.sh"], check=True)
    links, tested = restore(stage, ctx, attempt) if NEEDS[stage] else ({}, None)
    OUTPUT.mkdir()
    write(Path("provenance.json"), dict(stage=stage, context=ctx, attempt=attempt, parents=links, tested=tested))
    with open(os.environ["GITHUB_ENV"], "a") as out:
        print(f"APK={APK}\nBASELINE={BASELINE}\nBASELINE_VERSION={BASELINE_VERSION}", file=out)


def seal():
    data = read(Path("provenance.json"))
    check(data["stage"] == os.environ["GITHUB_JOB"] and data["context"] == context(), "Stage context changed")
    if data["stage"] == "validate":
        data["tested"] = read(OUTPUT / "tested.json")
    data["files"] = files(OUTPUT)
    check(data["files"] or data["stage"] == "source", "No stage outputs")
    write(OUTPUT / "receipt.json", data)


def verify_upgrade(directory, signed):
    result = read(directory / "result.json")
    continuity = read(signed / "version-and-signer-continuity.json")
    android = import_module("verify-release-version")
    check(continuity["status"] == "verified", "Missing signed APK verification")
    check(result["physicalDevice"] is False and result["seedSettleSeconds"] >= 35
          and result["backgroundSettleSeconds"] >= 5, "Missing persistence conditions")
    for role, version, code, sha in (("baseline", BASELINE_VERSION, BASELINE_CODE, BASELINE_SHA256),
                                     ("candidate", VERSION, CODE, digest(signed / APK))):
        check(continuity[role] == dict(applicationId=android.PACKAGE, versionName=version,
                                       versionCode=code, sha256=sha, signerSha256=android.PRODUCTION_SIGNER)
              and result[role + "ApkSha256"] == sha, f"Wrong {role} or certificate")
    check(result["status"] == "passed" and result["selectedFixtureTabRestored"] is True
          and result.get("baselineBlankBeforeSelection") is True and result.get("blankBeforeSelection") is True
          and result["uninstallOrDataClearBetweenVersions"] is False
          and result["noDefaultNetworkBeforeFirstLaunch"] is True
          and (result["beforeVersionCode"], result["afterVersionCode"], result["androidApi"])
          == (BASELINE_CODE, CODE, 35) and "Success" in (directory / "install-r.txt").read_text().splitlines(),
          "Missing in-place install or restored tab")
    check(all(result["uiCapture"][key] is False for key in
              ("targetInstrumentation", "targetDebugging", "appPrivateDataRead")), "Invalid UI proof")
    marker = result["marker"]
    check(re.fullmatch("signed-upgrade-[a-f0-9]{32}", marker), "Invalid storage marker")
    stores = dict.fromkeys(("local", "cookie", "indexed", "cache"), marker)
    for key in ("seedWriteStorage", "seedStorage", "baselineRestartStorage", "upgradedStorage"):
        check(result[key] == stores,
              f"Incomplete storage proof in {key}")
    tokens = set()
    last_capture = -1
    for phase in ("before-seed-write", "seed-write-completed", "baseline-seeded",
                  "baseline-blank", "baseline-restarted", "candidate-blank", "candidate-restored"):
        tree = ElementTree.parse(directory / f"{phase}.xml").getroot()
        token = tree.get("capture-token")
        elapsed = int(tree.get("captured-elapsed-ms"))
        check(token and token not in tokens and elapsed > last_capture and
              (directory / f"{phase}.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), "Stale UI capture")
        tokens.add(token)
        last_capture = elapsed
        if phase in ("baseline-blank", "candidate-blank"):
            import_module("signed-upgrade-smoke").Device.saved_fixture_tab(tree)
            continue
        if phase != "before-seed-write":
            responses = []
            for node in tree.iter("node"):
                text = node.get("text") or node.get("content-desc") or ""
                if marker in text and text.lstrip().startswith("{"):
                    responses.append(json.loads(text))
            check(stores in responses, f"Missing raw four-store readback in {phase}")
        if phase not in ("before-seed-write", "seed-write-completed"):
            r = result["markerObservations"][phase]
            check(r["captureToken"] == token and r["capturedElapsedMillis"] == elapsed
                  and r["selectedAddress"] == "https://appassets.androidplatform.net/test/index.html"
                  and r["readButtonTapped"] and r["completeFourKeyResponse"] and r["visibleResponse"]
                  and (phase == "baseline-seeded" or (r["freshUnreadRequired"] and r["unreadBeforeRead"])),
                  f"Invalid observation for {phase}")


WEB_ORIGIN = "https://wut-browser-web.pages.dev"


def web_files(archive):
    """Read the generated configuration as data, without executing release code."""
    with ZipFile(archive) as web:
        config = re.search(rb"^const SHELL = (.+);$", web.read("sw.js"), re.MULTILINE)
        check(config, "Missing Web shell")
        shell = json.loads(config.group(1))
        channels = shell["channels"]
        manifest = json.loads(web.read("shell-manifest.json"))
        check(channels["releaseChannel"] == "stable" and channels["version"] == VERSION
              and shell["base"] == manifest["base"] == "/" and shell["build"] == manifest["build"],
              "Web build does not match the Stable release")
        return {route: "sha256:" + hashlib.sha256(web.read(route[1:] or "index.html")).hexdigest()
                for route in ("/shell-manifest.json", "/sw.js", "/", "/network/network.json", "/network/direct-worker.js")}


def verified_assets():
    expected = inventory(DIST, package_only=PACKAGE_050)
    web_files(DIST / WEB_ARCHIVE)
    sums = (DIST / "SHA256SUMS").read_text().splitlines()
    check(sorted(sums) == sorted(f"{value[7:]}  ./{key}" for key, value in expected.items() if key != "SHA256SUMS"),
          "Incomplete or stale SHA256SUMS")
    return expected


def release_identity(release, ctx, notes):
    check(release["tag_name"] == TAG and release["target_commitish"] == ctx["source"]
          and release["name"] == f"Wut Browser {TAG}"
          and release["body"].replace("\r\n", "\n").rstrip() == notes.rstrip()
          and type(release["id"]) is int and release["id"] > 0,
          "Release belongs to a different run, source or version")


def missing_assets(assets, expected):
    seen = set()
    for item in assets:
        name = item["name"]
        check(name not in seen and name in expected and item["state"] == "uploaded" and item["size"] > 0
              and item["digest"] == expected[name], "Unexpected, incomplete, duplicated or changed draft asset")
        seen.add(name)
    return sorted(expected.keys() - seen)


def published(release, ctx, expected, notes):
    release_identity(release, ctx, notes)
    check(release["draft"] is False and ctx["channel"] == "stable" and release["prerelease"] is False
          and not missing_assets(release["assets"], expected), "Wrong published channel or asset inventory")
    ref = f"refs/tags/{TAG}"
    check(git("ls-remote", "--refs", "origin", ref) == ctx["source"] + "\t" + ref, "Wrong release tag")


def observe_draft(ctx, notes, expected=None, release_id=None):
    """Allow GitHub's read API to catch up after a write without repeating the write."""
    for retry in range(12):
        if retry:
            time.sleep(5)
        matches = drafts_and_releases()
        if not matches:
            continue
        draft = one(matches, TAG)
        release_identity(draft, ctx, notes)
        check(draft["draft"] is True and (release_id is None or draft["id"] == release_id),
              "Draft changed while waiting for GitHub")
        if expected is None or not missing_assets(draft["assets"], expected):
            return matches
    raise ValueError("Draft or its uploaded assets did not become visible")


def publish():
    ctx = context()
    expected = verified_assets()
    check(expected == read(INPUT / "verify/assets.json"), "Unverified distribution")
    notes = (DIST / "RELEASE_NOTES.md").read_text()
    matches = drafts_and_releases()
    if not matches:
        subprocess.run(["bash", "scripts/check-release-source.sh"], check=True)
        subprocess.run(["gh", "release", "create", TAG, "--repo", REPO, "--draft", "--target", ctx["source"],
                        "--title", f"Wut Browser {TAG}", "--notes-file", str(DIST / "RELEASE_NOTES.md")], check=True)
        matches = observe_draft(ctx, notes)
    release = one(matches, TAG)
    release_identity(release, ctx, notes)
    if release["draft"] is True:
        subprocess.run(["bash", "scripts/check-release-source.sh"], check=True)
        pending = missing_assets(release["assets"], expected)
        if pending:
            subprocess.run(["gh", "release", "upload", TAG, "--repo", REPO,
                            *(str(DIST / name) for name in pending)], check=True)
        matches = observe_draft(ctx, notes, expected, release["id"])
        release_id = verify_draft(matches, ctx["source"], expected)
        release_identity(matches[0], ctx, notes)
        check(release_id == release["id"], "Draft ID changed during upload")
        require_current(read(Path("provenance.json"))["tested"])
        subprocess.run(["bash", "scripts/check-release-source.sh"], check=True)
        check(ctx["channel"] == "stable", "Stable releases only")
        subprocess.run(["gh", "api", "--method", "PATCH", f"repos/{REPO}/releases/{release_id}",
                        "-F", "draft=false", "-F", "prerelease=false",
                        "-f", "make_latest=true", "--jq", ".html_url"], check=True)
    # If the response was lost after PATCH, a retry can only read back the identical publication.
    for retry in range(12):
        if retry:
            time.sleep(5)
        actual = api(f"releases/{release['id']}")
        release_identity(actual, ctx, notes)
        check(actual["id"] == release["id"], "Publication changed")
        if not actual["draft"] and git("ls-remote", "--refs", "origin", "refs/tags/" + TAG):
            break
    published(actual, ctx, expected, notes)
    write(OUTPUT / "publication.json", {"id": actual["id"], "url": actual["html_url"]})
    (OUTPUT / "RELEASE_NOTES.md").write_text(notes)


def post():
    ctx = context()
    receipt = read(INPUT / "publish/publication.json")
    expected = read(INPUT / "verify/assets.json")
    release = api(f"releases/tags/{TAG}")
    check(receipt["id"] == release["id"], "Release ID changed")
    published(release, ctx, expected, (INPUT / "publish/RELEASE_NOTES.md").read_text())
    if ctx["channel"] == "stable":
        for _ in range(6):
            if api("releases/latest")["id"] == release["id"]:
                break
            time.sleep(5)
        else:
            raise ValueError("GitHub Latest does not point to this release")
    verified, pages = {}, {}
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "download"
        for asset in release["assets"]:
            name = asset["name"]
            url = f"https://github.com/{REPO}/releases/download/{TAG}/{name}"
            check(asset["browser_download_url"] == url, "Unexpected download URL")
            subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
                            "--proto-redir", "=https", "--retry", "3", "--retry-all-errors", "-o", str(file), url],
                           check=True, timeout=600)
            check(file.stat().st_size == asset["size"] and "sha256:" + digest(file) == expected[name],
                  f"Public download mismatch for {name}")
            verified[name] = {"url": url, "digest": expected[name], "bytes": asset["size"]}
            write(OUTPUT / "downloads.json", verified)
            if name == WEB_ARCHIVE:
                pages.update(web_files(file))
            elif name == "wut-update.json":
                pages["/wut-update.json"] = expected[name]
    return pages


def promote_web():
    """Advance the Pages pin only after public downloads match the authenticated publication."""
    ctx = context()
    check(ctx["channel"] == "stable" and os.environ["GITHUB_JOB"] == "post", "Production only")
    asset = read(OUTPUT / "downloads.json")[WEB_ARCHIVE]
    check(asset["digest"] == read(INPUT / "verify/assets.json")[WEB_ARCHIVE]
          and api("releases/latest")["id"] == read(INPUT / "publish/publication.json")["id"],
          "Production release changed")
    pin = dict(release=TAG, archive=WEB_ARCHIVE, digest=asset["digest"])
    def create(path, data):
        return json.loads(subprocess.check_output(
            ["gh", "api", "--method", "POST", f"repos/{REPO}/git/{path}", "--input", "-"],
            input=json.dumps(data).encode()))["sha"]
    message = f"Deploy verified Wut Web from {TAG}"
    main = api("commits/main")
    if main["sha"] != ctx["source"]:
        check([p["sha"] for p in main["parents"]] == [ctx["source"]] and main["commit"]["message"] == message
              and [f["filename"] for f in main["files"]] == ["web/production-web.json"],
              "Main changed before Web promotion")
        import base64
        check(json.loads(base64.b64decode(api("contents/web/production-web.json?ref=" + main["sha"])["content"])) == pin,
              "Unexpected Web pin")
        write(OUTPUT / "web-promotion.json", dict(commit=main["sha"], **pin))
        return
    tree = create("trees", dict(base_tree=ctx["tree"], tree=[dict(path="web/production-web.json", mode="100644",
                  type="blob", content=json.dumps(pin, indent=2) + "\n")]))
    commit = create("commits", dict(message=message, tree=tree, parents=[ctx["source"]]))
    subprocess.run(["gh", "api", "--method", "PATCH", f"repos/{REPO}/git/refs/heads/main",
                    "-f", "sha=" + commit, "-F", "force=false"], check=True)
    write(OUTPUT / "web-promotion.json", dict(commit=commit, **pin))


def verify_live_web(expected, timeout=600):
    """Allow Pages to propagate. Never treat an old or partially updated site as success."""
    deadline = time.monotonic() + timeout
    while True:
        for route, want in expected.items():
            result = subprocess.run(["curl", "--fail", "--silent", "--show-error", "--proto", "=https",
                                     "--max-time", "15", "--max-filesize", "8388608",
                                     "-H", "Cache-Control: no-cache", WEB_ORIGIN + route], stdout=subprocess.PIPE)
            if result.returncode or "sha256:" + hashlib.sha256(result.stdout).hexdigest() != want:
                break
        else:
            return
        check(time.monotonic() < deadline, f"Public Web did not reach {TAG} at {route}")
        print(f"Waiting for {TAG} on Pages at {route}", flush=True)
        time.sleep(10)


def finish_stable():
    # Web is the last platform in the same publication, including packaging-only releases.
    pages = post()
    check("/sw.js" in pages and "/wut-update.json" in pages, "Missing Stable Web downloads")
    promote_web()
    verify_live_web(pages)
    check(api("releases/latest")["id"] == read(INPUT / "publish/publication.json")["id"],
          "Latest changed while deploying Web")
    write(OUTPUT / "web-live.json", dict(origin=WEB_ORIGIN, tag=TAG, files=pages))


if __name__ == "__main__":
    commands = {"prepare": prepare, "seal": seal, "related": ci_bindings,
                "upgrade": lambda: verify_upgrade(OUTPUT / "evidence/signed-upgrade", INPUT / "sign/distribution"),
                "verify": lambda: write(OUTPUT / "assets.json", verified_assets()),
                "publish": publish, "post": finish_stable}
    commands[one(sys.argv[1:], "command")]()
