"""Read-only GitHub provenance checks shared by CI and the production gate."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

REPO = "thanawutmalirum29-creator/Wut-Browser"
ENGINES = ("chromium", "firefox", "webkit")
WORKFLOWS = ("ci", "web", "web-experiments")
DESKTOP = ("linux", "windows")
UPDATE_CENTER_SOURCES = (
    "web/tests/update-center.mjs", "web/tests/local-runtime-support.mjs", "web/tests/helpers/pages-headers.mjs",
    "web/public/update-center.js", "web/public/sw-source.js", "web/scripts/build-shell.mjs",
    "web/scripts/pack-stable.py", "web/production-web.json", "web/package.json", "web/package-lock.json",
)
UPDATE_CENTER_STEPS = (
    "seed-owned-launcher-and-encrypted-host", "reject-sibling-window", "reject-corrupt-stable-bundle",
    "switch-to-released-stable", "offline-stable-preview-roundtrip", "reject-newer-storage-schema",
    "reject-active-game", "no-page-errors",
)


def check(value, reason):
    if not value:
        raise ValueError(reason)


def check_artifact_size(run, name, size):
    # The signing checkpoint includes the individual APKs as well as their ZIPs and patches.
    # The distribution includes the Android packages, desktop installers and host image.
    release = (run.get("path") == ".github/workflows/release.yml" and run.get("head_branch") == "main"
               and run.get("event") in ("workflow_run", "workflow_dispatch"))
    limits = {"release-sign": 2048, "release-assemble": 2560} if release else {}
    # Five universal builds (including Gecko) and their instrumentation APKs.
    # Only the CI input bundle needs this much space before manifest verification.
    if run.get("path") == ".github/workflows/ci.yml" and run.get("event") in ("pull_request", "push", "workflow_dispatch"):
        limits["android-inputs"] = 1792
    limit = limits.get(name, 1024) * 1024**2
    check(0 < size <= limit, f"Invalid artifact size for {name}: {size} bytes (limit {limit})")


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def api(path):
    return json.loads(subprocess.check_output(["gh", "api", f"repos/{REPO}/{path}"], text=True, timeout=45))


def one(rows, label):
    rows = list(rows)
    check(len(rows) == 1, f"Missing or ambiguous {label}")
    return rows[0]


def digest(path):
    with Path(path).open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def inputs(workflow, platform=None):
    # Explicit pins make a decision auditable even without a copy of the tree.
    paths = [f".github/workflows/{workflow}.yml", "scripts/merge_evidence.py", "scripts/impact.py"]
    if platform:
        paths += ["desktop/electron-builder.yml", "desktop/package.json", "desktop/package-lock.json",
                  "cloud/public/package-lock.json", "web/package-lock.json",
                  "app/src/main/assets/cloud/network.json", "scripts/desktop_evidence.py"]
    elif workflow == "ci":
        paths += ["gradle/wrapper/gradle-wrapper.properties", "app/build.gradle.kts", "core/build.gradle.kts",
                  "cloud/package-lock.json", "cloud/public/package-lock.json", "desktop/package-lock.json",
                  "cloud/Dockerfile", "scripts/verify-release-evidence.py"]
    else:
        paths += ["web/package-lock.json", "web/package.json", "web/vite.config.ts"]
    return {path: digest(path) for path in paths}


def environment(workflow, platform=None):
    # The complete tree binds build files, lockfiles, action revisions and test inventories.
    # Compare the external inputs that can drift without a source change as well.
    env = {key: os.environ[key] for key in ("ImageOS", "ImageVersion", "RUNNER_ARCH", "RUNNER_OS")}
    check(all(env.values()), "Missing hosted runner identity")
    if platform:
        from desktop_evidence import desktop_environment
        return desktop_environment(platform, env)
    env["chrome"] = subprocess.check_output(["google-chrome", "--version"], text=True).strip()
    if workflow == "ci":
        env["docker"] = subprocess.check_output(
            ["docker", "version", "--format", "{{.Server.Version}}"], text=True, timeout=20).strip()
        check(env["docker"], "Missing Docker engine identity")
        sdk = Path(os.environ["ANDROID_HOME"]) / "cmdline-tools/latest/bin/sdkmanager"
        listing = subprocess.check_output([sdk, "--list", "--channel=0"], text=True, timeout=90)
        available = listing.split("Available Packages:", 1)[1].split("Available Updates:", 1)[0]
        for pkg in ("emulator", "platform-tools", "build-tools;36.0.0", "platforms;android-36",
                    "system-images;android-35;google_apis;x86_64", "system-images;android-37.0;google_apis;x86_64"):
            env[pkg] = one((row[1].strip() for line in available.splitlines()
                            if len(row := line.split("|")) > 1 and row[0].strip() == pkg), pkg)
    return env


def verify_run(run, workflow, sha, event):
    check(run["status"] == "completed" and run["conclusion"] == "success", "Run not successful")
    check(run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO,
          "Untrusted source repository")
    check(run["event"] == event and run["head_sha"] == sha and
          run["path"] == f".github/workflows/{workflow}.yml", "Wrong workflow or SHA")


def check_carried(row, original, start):
    """GitHub gives a copied job a new ID, but never a new execution."""
    name = row["name"]
    times = (row.get("started_at"), row.get("completed_at"), start)
    check(all(isinstance(t, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", t) for t in times)
          and times[0] <= times[1] < times[2] and row.get("runner_id") and row.get("runner_name")
          and row.get("steps"), f"Missing original execution for {name}")
    check(all(row[k] == original.get(k) for k in
              ("started_at", "completed_at", "runner_id", "runner_name", "steps")),
          f"Changed carried execution for {name}")


class Evidence:
    def __init__(self, run):
        self.run = run
        self.downloaded = {}
        self._prior = None
        self.attempt = run["run_attempt"]
        self.latest_attempt = self.attempt
        prefix = f"actions/runs/{run['id']}"
        page = api(f"{prefix}/attempts/{self.attempt}/jobs?per_page=100")
        self.jobs = page["jobs"]
        # A truncated page could hide a newer failed occurrence of the job.
        check(len(self.jobs) == page.get("total_count"), "Incomplete attempt job inventory")
        url = f"{prefix}/artifacts?per_page=100"
        listing = api(url)
        self.artifacts = list(listing["artifacts"])
        total = listing.get("total_count")
        check(type(total) is int and total >= 0, "Incomplete artifact inventory")
        # Selective retries can accumulate more than one page of artifacts.
        # Refuse a partial or shifting inventory instead of selecting by order.
        for offset in range(100, total, 100):
            listing = api(f"{url}&page={offset // 100 + 1}")
            check(listing.get("total_count") == total, "Artifact inventory changed")
            self.artifacts.extend(listing["artifacts"])
        check(len(self.artifacts) == len({a["id"] for a in self.artifacts}) == total,
              "Incomplete artifact inventory")

    def for_job(self, name):
        """Resolve the actual producer. Never step past a failed, skipped or fresh execution."""
        ci = self.run.get("path") in {f".github/workflows/{workflow}.yml" for workflow in WORKFLOWS}
        row = None
        if any(j["name"] == name for j in self.jobs) or self.attempt == 1:
            self.require_jobs([name])
            if self.attempt == 1 or not ci:
                return self
            row = one((j for j in self.jobs if j["name"] == name), name)
            start = self.run.get("run_started_at")
            # Retry inventories may include a synthetic copy of a successful job.
            # Missing metadata never authorizes use of an earlier artifact.
            if not start or not row.get("completed_at") or row["completed_at"] >= start:
                return self
        if self._prior is None:
            number = self.attempt - 1
            prior = dict(self.run, run_attempt=number)
            if ci:
                prior = api(f"actions/runs/{self.run['id']}/attempts/{number}")
                check(prior["run_attempt"] == number and prior["status"] == "completed"
                      and all(prior[k] == self.run[k] for k in ("id", "head_sha", "head_branch", "event", "path"))
                      and prior["repository"]["id"] == prior["head_repository"]["id"]
                      == self.run["repository"]["id"] == self.run["head_repository"]["id"],
                      "Wrong prior CI attempt")
            self._prior = Evidence(prior)
            self._prior.downloaded = self.downloaded
            if ci:
                self._prior.latest_attempt = self.latest_attempt
        owner = self._prior.for_job(name)
        if row is not None:
            check_carried(row, one((j for j in owner.jobs if j["name"] == name), name), start)
        return owner

    def require_jobs(self, names, *, check_image=False):
        for name in names:
            job = one((j for j in self.jobs if j["name"] == name), name)
            check(job["run_attempt"] == self.attempt and job["run_id"] == self.run["id"]
                  and job["head_sha"] == self.run["head_sha"] and job["conclusion"] == "success",
                  f"Failed or stale job {name}")
            if check_image:
                step = one((s for s in job["steps"] if s["name"] == "Matching runner image"), "image check")
                check(step["conclusion"] == "success", "Runner changed during PR tests")

    def require_steps(self, job_name, steps):
        self.require_jobs([job_name])
        job = one((j for j in self.jobs if j["name"] == job_name), job_name)
        for name in steps:
            step = one((s for s in job["steps"] if s["name"] == name), name)
            check(step["conclusion"] == "success", f"Required step did not pass: {name}")

    def artifact(self, name):
        # A conflicting new archive, even an expired one, must not be hidden by a copied job.
        newer = {f"{name}-{n}" for n in range(self.attempt + 1, self.latest_attempt + 1)}
        check(not any(a["name"] in newer for a in self.artifacts), f"Conflicting newer artifact for {name}")
        name = f"{name}-{self.attempt}"
        item = one((a for a in self.artifacts if a["name"] == name), name)
        origin = item["workflow_run"]
        check(not item["expired"] and origin["id"] == self.run["id"] and
              origin["repository_id"] == origin["head_repository_id"] == self.run["repository"]["id"]
              and origin["head_sha"] == self.run["head_sha"], "Untrusted or expired artifact")
        check(re.fullmatch("sha256:[0-9a-f]{64}", item["digest"] or ""), "Missing artifact digest")
        return item

    def download(self, name, folder):
        item = self.artifact(name)
        with tempfile.TemporaryFile() as archive:
            subprocess.run(["gh", "api", f"repos/{REPO}/actions/artifacts/{item['id']}/zip"],
                           stdout=archive, stderr=subprocess.DEVNULL, check=True, timeout=300)
            archive.seek(0)
            check("sha256:" + hashlib.file_digest(archive, "sha256").hexdigest() == item["digest"],
                  f"Corrupted artifact {item['name']}")
            with zipfile.ZipFile(archive) as z:
                check_artifact_size(self.run, name, sum(i.file_size for i in z.infolist()))
                for entry in z.infolist():
                    path = Path(entry.filename)
                    check(not path.anchor and ".." not in path.parts and path.parts and
                          "\\" not in entry.filename and ":" not in entry.filename, "Unsafe archive path")
                    if entry.is_dir():
                        continue
                    target = folder / path
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with z.open(entry) as src, target.open("xb") as dst:
                        shutil.copyfileobj(src, dst)
        self.downloaded[item["name"]] = {"id": item["id"], "digest": item["digest"]}
        return item

    def receipt(self, directory, platform=None, *, exact=True):
        self.download(f"source-{platform}" if platform else "source", directory)
        data = json.loads((directory / "source.json").read_text())
        check(data["run"] == self.run["id"] and data["attempt"] == self.attempt, "Wrong receipt")
        check(data["repository"] == REPO and data["platform"] == platform and data["workflow"] in WORKFLOWS and
              (not exact or data["inputs"] == inputs(data["workflow"], platform)), "Repository, lane or build inputs changed")
        return data


def verify_pr(workflow, main, tree, before, env, directory, platform=None):
    check(env and git("rev-parse", "HEAD", "HEAD^{tree}").splitlines() == [main, tree], "Unknown source or environment")
    pr = one((p for p in api(f"commits/{main}/pulls") if p["merged_at"] and p["merge_commit_sha"] == main
              and p["base"]["ref"] == "main"), "merged PR")
    check(pr["base"]["repo"]["full_name"] == pr["head"]["repo"]["full_name"] == REPO, "Fork or wrong base")
    head = pr["head"]["sha"]
    runs = api(f"actions/workflows/{workflow}.yml/runs?event=pull_request&head_sha={head}&per_page=100")
    # Never search back past a newer failure. Deleted branches can leave run.pull_requests empty.
    run = runs["workflow_runs"][0]
    verify_run(run, workflow, head, "pull_request")
    check(run["updated_at"] <= pr["merged_at"], "PR attempt finished after merge")
    evidence = Evidence(run)
    planner = evidence.for_job("evidence")
    owner = evidence.for_job(f"desktop-{platform}") if platform and evidence.attempt > 1 else planner
    data = owner.receipt(directory, platform)
    check(data["pr"] == pr["number"] and data["tree"] == tree and data["environment"] == env
          and data["workflow"] == workflow and data["mode"] == "test", "PR, workflow, tree or environment differs")
    tested = data["commit"]
    check(re.fullmatch("[a-f0-9]{40}", tested), "Bad tested commit")
    commit = api(f"git/commits/{tested}")
    check(commit["tree"]["sha"] == tree and [p["sha"] for p in commit["parents"]] == [before, head],
          "PR merge parents or tree changed")
    return evidence, tested


def web_inventory(workflow):
    if workflow == "web-experiments":
        return {"Owned WASI host and package contracts": "wut-runtime-prototype-host",
                **{f"Owned runtime contracts on {e}": f"wut-runtime-prototype-{e}" for e in ENGINES}}
    return {"static-web": "wut-web", "PWA and local files on Linux WebKit": "wut-webkit-pwa",
            **{f"Owned runtime on {e}": f"wut-runtime-{e}" for e in ENGINES},
            **{f"Cloud Play from Wut Web on {e}": f"wut-web-cloud-{e}" for e in ENGINES}}


def verify_update_center(folder, engine, build_checks):
    """Require the tested channel switch, exact source and preserved build, not a console success line."""
    report = json.loads((folder / "report.json").read_text())
    check(report["schema"] == 1 and report["status"] == "passed", "Incomplete Update Center report")
    expected_sources = {path: digest(path) for path in UPDATE_CENTER_SOURCES}
    check(report["sources"] == expected_sources and report["sourcesAfter"] == expected_sources,
          "Update Center source drift")
    row = one(report["engines"], "Update Center engine")
    check(row["engine"] == engine and engine in ENGINES and row["status"] == "passed" and row["version"]
          and row["pageErrors"] == [], "Incorrect Update Center engine result")
    check([step["name"] for step in row["steps"]] == list(UPDATE_CENTER_STEPS)
          and all(step["status"] == "passed" for step in row["steps"]), "Missing Update Center scenario")
    check(re.fullmatch(r"stage-[A-Za-z0-9_-]+", report["snapshot"]), "Unsafe Update Center snapshot")
    snapshot = folder / report["snapshot"]
    check(snapshot.is_dir() and not snapshot.is_symlink(), "Missing Update Center snapshot")
    files = report["distribution"]
    check(files and all(isinstance(item["path"], str) and re.fullmatch(r"[A-Za-z0-9_./-]+", item["path"])
                        and not item["path"].startswith("/") and ".." not in item["path"].split("/")
                        for item in files), "Unsafe Update Center distribution")
    names = [item["path"] for item in files]
    check(len(set(names)) == len(names), "Duplicate Update Center asset")
    actual = []
    for path in snapshot.rglob("*"):
        check(not path.is_symlink(), "Unexpected Update Center symlink")
        if path.is_file():
            actual.append(path.relative_to(snapshot).as_posix())
    check(sorted(actual) == sorted(names), "Update Center asset inventory changed")
    for item in files:
        path = snapshot / item["path"]
        check(path.stat().st_size == item["bytes"] and digest(path) == item["sha256"],
              "Update Center snapshot integrity failed")
    manifest = json.loads((snapshot / "shell-manifest.json").read_text())
    check(report["shell"] == manifest and manifest["schema"] == 1 and manifest["base"] == "/"
          and re.fullmatch("[a-f0-9]{24}", manifest["build"]), "Wrong Update Center shell")
    assets = manifest["assets"]
    check(assets, "Empty Update Center shell")
    canonical = set()
    for asset in assets:
        route = asset["path"]
        check(isinstance(route, str) and re.fullmatch(r"/[A-Za-z0-9_./-]*", route)
              and ".." not in route.split("/") and "//" not in route, "Unsafe Update Center shell route")
        name = route[1:] + ("index.html" if route.endswith("/") else "")
        check(name not in canonical, "Duplicate Update Center shell route")
        canonical.add(name)
        expected = "sha256-" + base64.b64encode(bytes.fromhex(digest(snapshot / name))).decode()
        check(asset["integrity"] == expected, "Update Center shell asset integrity failed")
    checks = build_checks.read_text().splitlines()
    for name in names:
        check(digest(snapshot / name) + "  dist/" + name in checks, "Update Center build mismatch")
    pin = json.loads(Path("web/production-web.json").read_text())
    version = re.fullmatch(r"wut-web-(\d+\.\d+\.\d+)-static\.zip", pin["archive"])
    stable = report["stable"]
    check(version and stable["version"] == version[1] and re.fullmatch("[a-f0-9]{64}", stable["bundleSha256"]),
          "Wrong Update Center Stable version")
    bundle = snapshot / "channels" / (stable["bundleSha256"] + ".json")
    check(list((snapshot / "channels").iterdir()) == [bundle] and digest(bundle) == stable["bundleSha256"],
          "Wrong Update Center Stable package")
    configuration = one(re.findall(r"^const SHELL = (\{.*\});$", (snapshot / "sw.js").read_text(), re.M),
                        "generated service worker configuration")
    worker = json.loads(configuration)
    declared = worker["channels"]["stable"]
    check(worker["build"] == manifest["build"] and declared["version"] == stable["version"]
          and declared["sha256"] == stable["bundleSha256"]
          and declared["path"] == "/channels/" + bundle.name, "Update Center worker pins another package")


def verify_web(evidence, workflow, tested, root):
    inventory = web_inventory(workflow)
    for job, name in inventory.items():
        origin = evidence.for_job(job)
        origin.require_jobs([job], check_image=evidence.run["event"] == "pull_request")
        folder = root / name
        origin.download(f"{name}-{tested}", folder)
        if name.startswith("wut-web-cloud-"):
            sources = git("rev-parse", "HEAD:web", "HEAD:app/src/main/assets/cloud", "HEAD:cloud")
            check((folder / "source.txt").read_text().strip() == tested + "\n" + sources, "Wrong cloud sources")
            checks = folder / "sha256.txt"
            engine = name.removeprefix("wut-web-cloud-")
            reports = ["profiles", "profiles-upgrade", "result"]
            if engine in ("chromium", "webkit"):
                origin.require_steps(job, ["Check local touch keyboard with a stopped origin"])
            if engine == "chromium":
                reports.append("unified")
                origin.require_steps(job, ["Verify unified Local and Cloud tabs"])
            for report in reports:
                details = json.loads((folder / (report + ".json")).read_text())
                check(details["status"] == "passed", f"Incomplete {engine} {report} evidence")
                if report == "result":
                    check(details["engine"] == engine and details["stream"] is True, "Wrong Web stream evidence")
            check(digest("cloud/package-lock.json") + "  ../cloud/package-lock.json" in
                  checks.read_text().splitlines(), "Cloud lockfile mismatch")
        else:
            source = one(folder.rglob("source-sha.txt"), "source marker")
            if name == "wut-web":
                for report in ("browser-report.json", "hosting-report.json"):
                    data = json.loads(one(folder.rglob(report), report).read_text())
                    check(data["status"] == "passed" and data["assertions"] > 0, f"Incomplete {report}")
                for file in ("sw.js", "shell-manifest.json"):
                    check(digest(folder / "dist" / file) + "  dist/" + file in
                          source.with_name("build-sha256.txt").read_text().splitlines(), "Static build mismatch")
            prototype = workflow == "web-experiments"
            subtree = "experiments" if prototype else "web"
            marker = source.with_name(subtree + "-tree-sha.txt")
            check(source.read_text().strip() == tested and marker.read_text().strip() ==
                  git("rev-parse", "HEAD:web/experiments" if prototype else "HEAD:web"), "Wrong Web sources")
            check(source.with_name("node-version.txt").read_text().strip() == "v24.24.0", "Node drift")
            checks = source.with_name("harness-sha256.txt" if prototype else "build-sha256.txt")
            if not prototype and name.startswith("wut-runtime-"):
                engine = name.removeprefix("wut-runtime-")
                origin.require_steps(job, ["Verify Stable and Preview switching with retained data"])
                channel = one(folder.rglob(f"update-center-{engine}/report.json"), "Update Center report")
                verify_update_center(channel.parent, engine, checks)
        check(checks.stat().st_size and any(f.is_file() and f.stat().st_size and f.suffix in (".json", ".png")
                                          for f in folder.rglob("*")), f"Missing results for {name}")
        if name != "wut-runtime-prototype-host":
            check(digest("web/package-lock.json") + "  package-lock.json" in checks.read_text().splitlines(), "Lockfile mismatch")


def pipeline_only(before, head):
    # A CI-only change gets contract tests, never a reusable application receipt.
    if not before or not re.fullmatch("[a-f0-9]{40}", before):
        return False
    paths = git("diff", "--name-only", "-z", before, head).rstrip("\0").split("\0")
    return all(path.startswith(".github/workflows/") or path in {
        "scripts/merge_evidence.py", "scripts/test_merge_evidence.py", "scripts/verify-release-evidence.py",
        ".github/actions/cloud-sample/action.yml", "docs/CI_REUSE.md"} for path in paths)


def plan(workflow, platform=None):
    check(workflow in WORKFLOWS and (not platform or workflow == "ci" and platform in DESKTOP), "Bad workflow")
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    kind = os.environ["GITHUB_EVENT_NAME"]
    head, tree = git("rev-parse", "HEAD", "HEAD^{tree}").splitlines()
    check(head == os.environ["GITHUB_SHA"], "Unexpected checkout")
    before = event.get("before") if kind == "push" else event.get("pull_request", {}).get("base", {}).get("sha")
    message = (event.get("head_commit") or {}).get("message", "")
    data = dict(workflow=workflow, repository=os.environ["GITHUB_REPOSITORY"], platform=platform,
                inputs=None, run=int(os.environ["GITHUB_RUN_ID"]), attempt=int(os.environ["GITHUB_RUN_ATTEMPT"]),
                commit=head, tree=tree, before=before, pr=event.get("number"), mode="test",
                environment=None, reason="Run required suites")
    from cloud_evidence import channel_for, remaining
    channel = channel_for(kind, event) if workflow == "ci" and not platform else "smoke"
    minutes = remaining(channel)
    try:
        data["inputs"] = inputs(workflow, platform)
        if kind in ("pull_request", "push", "workflow_dispatch"):
            env = data["environment"] = environment(workflow, platform)
            if kind == "pull_request":
                from impact import decide
                decide(event, data)
            elif kind in ("push", "workflow_dispatch"):
                from impact import record_inputs
                record_inputs(data)
            if kind == "push" and os.environ["GITHUB_REF"] == "refs/heads/main":
                with tempfile.TemporaryDirectory() as temp:
                    root = Path(temp)
                    check(data["repository"] == REPO, "Wrong repository")
                    evidence, tested = verify_pr(workflow, head, tree, before, env, root / "pr", platform)
                    if platform:
                        from desktop_evidence import verify_desktop
                        verify_desktop(evidence.for_job(f"desktop-{platform}"), tested, platform, env, root / "desktop")
                    elif workflow == "ci":
                        from importlib import import_module
                        gate = import_module("verify-release-evidence")
                        proof = gate.validate_run(evidence, tested, root,
                                                  "promote" if channel == "stable" else channel, channel)
                        minutes = remaining(channel, proof["cloudPlay"])
                        data["baseChannel"] = proof["baseChannel"]
                    else:
                        verify_web(evidence, workflow, tested, root)
                    data.update(mode="reuse", origin=[evidence.run["id"], evidence.attempt, tested],
                                artifacts=evidence.downloaded, reason="Verified previous test results. Source tree matched. "
                                "Reused verified CI evidence. Redundant tests skipped.")
    except (Exception, SystemExit) as error:
        for key in ("reused", "retire", "required", "schedule"):
            data.pop(key, None)
        minutes = remaining(channel)
        data.pop("baseChannel", None)
        data.update(mode="test", reason=f"Full checks required ({type(error).__name__}): {str(error)[:180]}")
    Path("source.json").write_text(json.dumps(data, indent=2))
    summary = f"### {platform or workflow} · {data['mode']}\n\n{data['reason']}\n\nCommit `{head}` · Tree `{tree}`\n"
    if "origin" in data:
        run, attempt, tested = data["origin"]
        summary += f"\n[PR run {run}, attempt {attempt}](https://github.com/{REPO}/actions/runs/{run}) · Tested `{tested}`\n"
    for group, record in data.get("schedule", {}).items():
        actions = [record[k] for k in ("impact", "await", "action") if k in record]
        summary += f"\n**{group}** · " + " → ".join(actions) + "\n"
    for item in data.get("retire", []):
        summary += f"\nCancel Superseded · candidate {item['run']} · pending final guard\n"
    for group, proof in data.get("reused", {}).items():
        summary += (f"\n**{group} · UNAFFECTED · REUSED** [run {proof['run']}, attempt {proof['attempt']}]"
                    f"(https://github.com/{REPO}/actions/runs/{proof['run']}) · {proof['source']} → {head}\n")
    for group, reason in data.get("required", {}).items():
        summary += f"\n**{group} · STALE · REQUIRED** {reason}\n"
    if not data.get("required") and not data.get("reused"):
        summary += "\n**REUSED**\n" if data["mode"] == "reuse" else "\n**REQUIRED**\n"
    print(summary)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
        out.write(summary)
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        print("mode=" + data["mode"], file=out)
        print("channel=" + channel, file=out)
        print("minutes=" + json.dumps(minutes), file=out)
        print("retire=" + json.dumps([r["run"] for r in data.get("retire", [])]), file=out)
        # Reuse test results only. Never sign or distribute a PR's binaries.
        packages = data["mode"] == "test" or (data["mode"] == "reuse" and message.startswith("[publish-"))
        if workflow == "ci" and not platform:
            for group in ("android", "cloud", "host"):
                reused = group in data.get("reused", {})
                mode = "reuse" if reused or data["mode"] == "reuse" else "test"
                print(group + "=" + mode, file=out)
            packages = packages or data["mode"] == "incremental" and "host" not in data["reused"]
        print("packages=" + str(packages).lower(), file=out)
        print("image=" + os.environ.get("ImageVersion", ""), file=out)


def related():
    """Do not sign before applicable Web checks complete, including on a fast reuse path."""
    import time
    main = git("rev-parse", "HEAD")
    paths = git("diff", "--name-only", "-z", "HEAD^1", "HEAD").split("\0")
    scopes = {"web": ("web/", "cloud/", "app/src/main/assets/cloud/", "extensions/firefox-containers/"),
              "web-experiments": ("web/experiments/", "web/package.json", "web/package-lock.json")}
    verified = []
    deadline = time.monotonic() + 1200
    for flow, prefixes in scopes.items():
        if flow != "web" and not any(p.startswith(prefixes) or p == f".github/workflows/{flow}.yml" for p in paths):
            continue
        while True:
            runs = api(f"actions/workflows/{flow}.yml/runs?event=push&branch=main&head_sha={main}")["workflow_runs"]
            if runs and runs[0]["status"] == "completed":
                break
            check(time.monotonic() < deadline, f"Missing or pending {flow}")
            time.sleep(20)
        run = runs[0]
        verify_run(run, flow, main, "push")
        evidence = Evidence(run)
        with tempfile.TemporaryDirectory() as tmp:
            data = evidence.for_job("evidence").receipt(Path(tmp) / "receipt")
            check(data["commit"] == main and data["tree"] == git("rev-parse", "HEAD^{tree}")
                  and data["workflow"] == flow, "Wrong Web receipt")
            if data["mode"] == "reuse":
                evidence, tested = verify_pr(flow, main, data["tree"], data["before"], environment(flow),
                                             Path(tmp) / "pr")
                check(data["origin"] == [evidence.run["id"], evidence.attempt, tested], "Web attempt changed")
                verify_web(evidence, flow, tested, Path(tmp))
                check(evidence.downloaded == data["artifacts"], "Web artifacts changed after reuse")
            else:
                check(data["mode"] == "test", "No Web test run")
                verify_web(evidence, flow, main, Path(tmp))
            if flow == "web":
                from desktop_evidence import WEB_ARCHIVE
                dist = Path(tmp) / "wut-web/dist"
                expected = {f.relative_to(dist).as_posix(): digest(f) for f in dist.rglob("*") if f.is_file()}
                with zipfile.ZipFile(Path("distribution") / WEB_ARCHIVE) as z:
                    check(len(z.namelist()) == len(expected) and
                          expected == {name: hashlib.sha256(z.read(name)).hexdigest() for name in z.namelist()},
                          "Static release differs from the tested Web build")
        verified.append([flow, run["id"], run["run_attempt"], main, "push"])
        if data["mode"] == "reuse":
            verified.append([flow, evidence.run["id"], evidence.attempt, tested, "pull_request"])
        print(f"Verified {flow} run {run['id']} for {main}")
    return verified


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["--related"]:
        related()
    else:
        plan(os.environ["WUT_WORKFLOW"], os.environ.get("WUT_DESKTOP"))
