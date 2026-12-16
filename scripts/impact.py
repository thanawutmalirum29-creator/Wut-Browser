"""PR-only component reuse. A component decision cannot certify a release."""
from hashlib import sha256
from functools import lru_cache
import posixpath
import subprocess
from importlib import import_module
import json
from pathlib import Path
import re
import tempfile
import time
from urllib.parse import quote

from merge_evidence import Evidence, REPO, api, check, git, verify_web

# Input sets follow the build and test consumers. The relative-import scan
# below adds cross-component edges. Unknown root inputs affect every job.
DEPS = {
    "native": ("core", "android-host", "android-ui", "android-network", "android-perf", "android-keyboard"),
    "clock": (), "core": (), "android-ui": ("clock",), "android-network": (), "android-perf": (), "android-keyboard": (),
    "android-host": ("protocol", "receiver"),
    "receiver": ("protocol", "direct-client", "keyboard", "network"),
    "network": (), "keyboard": (), "direct-client": (), "protocol": (),
    "web": ("web-app", "host-tests", "cloud-tests", "cloud-runtime", "gateway", "provider", "docker", "web-ci"),
    "web-app": ("web-runtime", "experiments-source", "web-ui", "web-perf", "receiver", "web-deps"),
    "web-runtime": (), "web-deps": (), "web-ui": (), "web-perf": (),
    "web-experiments": ("experiments-source", "web-deps", "prototype-ci"), "experiments-source": (),
    "windows": ("desktop", "ci"), "linux": ("desktop", "ci"),
    "desktop": ("clock", "web-app", "supervisor", "gateway", "desktop-packaging"),
    "desktop-packaging": (),
    "gateway": ("protocol", "cloud-runtime", "direct-host"),
    "direct-host": ("direct-client",), "cloud-runtime": ("protocol", "receiver", "web-runtime"),
    "supervisor": ("cloud-runtime",), "provider": ("cloud-runtime",),
    "docker": ("supervisor", "gateway", "web-runtime"),
    "android": ("native", "ci", "android-tests"),
    "android-tests": (), "ci": (), "web-ci": (), "prototype-ci": (),
    "host": ("web-app", "desktop", "docker", "provider", "ci", "cloud-tests", "host-tests"),
    "host-tests": ("gateway", "supervisor", "web-app"),
    "cloud": ("cloud-runtime", "cloud-tests", "ci"),
    "cloud-tests": ("provider",), "packaging": (), "scheduling": (),
    "release": ("android", "cloud", "host", "windows", "linux", "web", "packaging"),
}
SCHEMA = 2
ANDROID_BUILD = ("build", "android-core", "android-app", "android-lint")
CLOUD_PLAY = tuple(f"cloud-play-{n}" for n in range(1, 5))
SUITES = {
    "android": (*ANDROID_BUILD, "device-tests", "device-tests-api35-regression"),
    "cloud": (*CLOUD_PLAY, "cloud-smoke-1", "cloud-smoke-2", "cloud-smoke-4", "cloud-smoke-6", "cloud-smoke-8"),
    "host": ("cloud-host",), "windows": ("desktop-windows",), "linux": ("desktop-linux",),
}


def category(path):
    if path.startswith("app/src/main/assets/clock/"):
        return "clock"
    if path == "app/src/main/assets/cloud" or path.startswith("app/src/main/assets/cloud/"):
        name = path.rsplit("/", 1)[1]
        if name.startswith("direct-"):
            return "direct-client"
        if "keyboard" in name or "editor" in name:
            return "keyboard"
        return "network" if name.startswith("network") else "receiver"
    if path.startswith("app/"):
        if "/host/" in path or "CloudHost" in path or "DirectHosts" in path:
            return "android-host"
        for token, component in (("Keyboard", "android-keyboard"), ("Performance", "android-perf"),
                                 ("Network", "android-network"), ("/ui/", "android-ui")):
            if token in path:
                return component
        return "native"
    if path.startswith("core/"):
        return "core"
    if path.startswith("gradle/") or path in ("gradlew", "gradlew.bat", "gradle.properties",
                                              "build.gradle.kts", "settings.gradle.kts"):
        return "native"
    if path.startswith("cloud/test/") or path in ("cloud/deploy/agent-package.mjs", "web/runtime-source/LICENSE"):
        return "cloud-tests"
    if path.startswith("cloud/public/test/"):
        return "host-tests"
    if path.startswith("cloud/public/"):
        if path.endswith("/protocol.mjs"):
            return "protocol"
        return "direct-host" if "/direct" in path else "gateway"
    if path.startswith("cloud/controller/"):
        return "provider"
    if path.startswith(("cloud/deploy/", "cloud/Dockerfile", "cloud/compose.", "cloud/install-")):
        return "docker"
    if path.startswith("cloud/"):
        return "protocol" if path in ("cloud/control.mjs", "cloud/runtime.mjs") else "cloud-runtime"
    if path.startswith("web/package"):
        return "web-deps"
    if path.startswith("web/experiments/"):
        return "experiments-source"
    if path.startswith("web/public/runtime/"):
        return "web-runtime"
    if path.startswith("web/src/runtime/"):
        return "web-perf"
    if path.startswith("web/src/"):
        return "web-ui"
    if path.startswith(("web/", "extensions/")):
        return "web-app"
    if path.startswith(("desktop/host/", "desktop/supervisor/", "desktop/package")):
        return "supervisor"
    if path.startswith("desktop/"):
        if path.endswith((".nsh", ".nsi")):
            return "windows"
        if path.startswith(("desktop/scripts/", "desktop/electron-builder")):
            return "desktop-packaging"
        return "desktop"
    # Frequent handoffs describe completed work; they are not application or
    # build inputs. Keep this explicit: unknown root files and AGENTS.md still
    # invalidate all groups, and release notes remain part of qualification.
    if path.startswith("docs/") and path != "docs/RELEASE_NOTES.md" or path in {
        "README.md", "AI_HANDOFF.md", "HANDOFF.md", "PROJECT_STATUS.md", "PROJECT_STATE.md",
    }:
        return "documentation"
    # The isolated cancellation job cannot build, test or provide evidence.
    # Its policy has its own hash. Actual verifier changes remain universal.
    if path == ".github/workflows/pr-retire.yml":
        return "scheduling"
    if path.startswith(".github/actions/cloud-sample/") or path == "scripts/cloud_evidence.py":
        return "cloud-tests"
    if path in (".github/workflows/release.yml", "scripts/SignDesktop.java", "scripts/release_assets.py",
                "scripts/release_pipeline.py", "scripts/test_release_pipeline.py", "scripts/release_notes.py",
                "scripts/package-cloud.sh", "scripts/check-release-source.sh", "scripts/signed-upgrade-smoke.py"):
        return "packaging"
    if path.startswith("scripts/") and (path.startswith("scripts/android_") or path.endswith("-device-test.sh")
            or path in ("scripts/device-tests.sh", "scripts/api35-regression-tests.sh", "scripts/prepare-device-inputs.sh",
                        "scripts/gaming_evidence.py", "scripts/profile_evidence.py", "scripts/parse-instrumentation.py",
                        "scripts/verify-network-fixture-packaging.py", "scripts/generate-network-fixture-pki.py")):
        return "android-tests"
    return {".github/workflows/ci.yml": "ci", ".github/workflows/web.yml": "web-ci",
            ".github/workflows/web-experiments.yml": "prototype-ci"}.get(path, "*")


@lru_cache(maxsize=1)
def imports():
    # Git reads tracked content only. No checked-out program or dependency is executed.
    # Include imports, require(), and new URL(..., import.meta.url) boundaries.
    result = {}
    patterns = ["*.js", "*.mjs", "*.cjs", "*.ts", "*.tsx", "*.html"]
    raw = subprocess.check_output(["git", "grep", "-I", "-z", "-E", r"""['"]\.\.?/""", "HEAD", "--", *patterns])
    for row in raw.decode("utf-8", "replace").splitlines():
        name, sep, line = row.partition("\0")
        if not sep:
            continue
        path = name.removeprefix("HEAD:")
        src = category(path)
        for ref in re.findall(r"""(?:from\s+|import\s*(?:\(\s*)?|require\(\s*|new URL\(\s*)['"](\.\.?/[^'"?#\s]+)""", line):
            resolved = posixpath.normpath(posixpath.join(posixpath.dirname(path), ref))
            if resolved == "desktop/network.json":
                resolved = "app/src/main/assets/cloud/network.json"
            dest = category(resolved)
            if dest not in ("*", src):
                result.setdefault(src, set()).add(dest)
    return result


def closure(group, edges=None):
    edges = imports() if edges is None else edges
    found, pending = {"*"}, [group]
    while pending:
        name = pending.pop()
        if name not in found:
            found.add(name)
            pending.extend((*DEPS.get(name, ()), *edges.get(name, ())))
    return found


@lru_cache(maxsize=1)
def local_tree():
    entries = {}
    for row in git("ls-tree", "-rz", "HEAD").rstrip("\0").split("\0"):
        meta, path = row.split("\t", 1)
        entries[path] = meta
    return entries


@lru_cache(maxsize=12)
def remote_tree(tree):
    data = api(f"git/trees/{tree}?recursive=1")
    check(data.get("truncated") is False and data["sha"] == tree, "Incomplete Git tree")
    rows = [r for r in data["tree"] if r["type"] != "tree"]
    entries = {r["path"]: f"{r['mode']} {r['type']} {r['sha']}" for r in rows}
    check(entries and len(entries) == len(rows), "Duplicate or empty tree")
    return entries


def identity(*parts):
    return sha256(json.dumps([SCHEMA, *parts], sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def fingerprint(entries, group, env):
    include = closure(group)
    rows = sorted((name, oid) for name, oid in entries.items() if category(name) in include)
    check(rows and env, "Missing environment or component")
    return identity(group, sorted(include), rows, env)


def groups(workflow, platform):
    return (platform,) if platform else (("android", "cloud", "host") if workflow == "ci" else (workflow,))


def suites(group, qualify=False, development=False):
    if group in ("web", "web-experiments"):
        from merge_evidence import web_inventory
        return tuple(web_inventory(group))
    if group == "android" and (development or qualify):
        from android_matrix import matrices
        matrix = matrices(development, qualify)
        if development:
            return (*ANDROID_BUILD, *("device-api35-" + g for g in matrix["api35"]),
                    *("device-api37-" + name for name in matrix["lanes"]))
        return (*SUITES[group], *("device-api37-" + name for name in matrix["lanes"] if name != "canonical"))
    return SUITES[group]


def record_inputs(data, qualify=False, development=False):
    entries, env = local_tree(), data["environment"]
    scope = groups(data["workflow"], data["platform"])
    data["schema"] = SCHEMA
    data["fingerprints"] = {g: fingerprint(entries, g, env) for g in scope}
    data["components"] = {name: fingerprint(entries, name, env) for name in DEPS}
    data["suites"] = {g: {j: identity(data["fingerprints"][g], j) for j in suites(g, qualify, development)} for g in scope}


def request(event, data):
    pr = event["pull_request"]
    check(data["repository"] == REPO and pr["head"]["repo"]["full_name"] == pr["base"]["repo"]["full_name"] == REPO
          and data["pr"] == pr["number"] and pr["base"]["ref"] == "main", "External or ambiguous PR")
    check(git("rev-parse", "HEAD^1", "HEAD^2").splitlines() == [data["before"], pr["head"]["sha"]],
          "PR checkout does not match merge parents")
    return pr



# Only wait on older IDs. No retry can introduce an edge back to our run.
ACTIVE = {"queued", "in_progress", "requested", "waiting", "pending"}
WAIT_SECONDS = {"android": 1800, "cloud": 480, "host": 540, "web": 540,
                "web-experiments": 420, "linux": 600, "windows": 900}


def related(run, pr, data):
    return (0 < run["id"] < data["run"] and run["path"] == f".github/workflows/{data['workflow']}.yml"
            and run["event"] == "pull_request" and run["head_branch"] == pr["head"]["ref"]
            and run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
            and [p["number"] for p in run["pull_requests"]] == [pr["number"]]
            and bool(re.fullmatch("[0-9a-f]{40}", run["head_sha"])))


def predecessors(pr, data):
    branch = quote(pr["head"]["ref"], safe="")
    endpoint = f"actions/workflows/{data['workflow']}.yml/runs?event=pull_request&branch={branch}&per_page=30"
    return sorted((r for r in api(endpoint)["workflow_runs"] if related(r, pr, data)),
                  key=lambda r: r["id"], reverse=True)


@lru_cache(maxsize=16)
def ancestor(old, new):
    if old != new:
        delta = api(f"compare/{old}...{new}?per_page=1")
        check(delta["status"] == "ahead" and delta["merge_base_commit"]["sha"] == old,
              "Previous PR head is not an ancestor")


def source_tree(run, prior, data):
    check(prior["pr"] == data["pr"] and prior["before"] == data["before"] and
          prior["workflow"] == data["workflow"] and re.fullmatch("[0-9a-f]{40}", prior["commit"]),
          "PR or base changed")
    commit = api("git/commits/" + prior["commit"])
    check(commit["tree"]["sha"] == prior["tree"] and
          [p["sha"] for p in commit["parents"]] == [data["before"], run["head_sha"]], "Wrong tested merge")
    return remote_tree(prior["tree"])


def compare_sources(old, new, names):
    # A matching tree here is only a scheduling hint. Receipts and actual
    # environment checks are mandatory before using any result.
    return {g: fingerprint(old, g, "source") == fingerprint(new, g, "source") for g in names}


def can_retire(run, pr, data, matching, jobs):
    # GitHub can cancel a run, not one running matrix child. Keep mixed
    # runs if even one of their components could still provide evidence.
    names = ("android", "cloud", "host", "linux", "windows") if data["workflow"] == "ci" else (data["workflow"],)
    return (related(run, pr, data) and run["status"] in ACTIVE and run["run_attempt"] == 1
            and run["head_sha"] != pr["head"]["sha"] and data["attempt"] == 1
            and set(matching) == set(names) and all(matching[g] is False for g in names)
            and bool(jobs) and any(j["status"] in ACTIVE for j in jobs)
            and all(j["name"] in {"evidence", "verify-complete-evidence", "retire", "retire / guard"}
                    or any(j["name"] in suites(g, True) for g in names)
                    or j["name"].startswith("cloud-endurance-") and j["conclusion"] == "skipped"
                    for j in jobs))


def retire_candidates(runs, pr, data):
    if data["platform"] or data["attempt"] != 1:
        return []
    names = ("android", "cloud", "host", "windows", "linux") if data["workflow"] == "ci" else (data["workflow"],)
    found = []
    for run in [r for r in runs if r["status"] in ACTIVE][:5]:
        try:
            ancestor(run["head_sha"], pr["head"]["sha"])
            evidence = Evidence(run)
            with tempfile.TemporaryDirectory() as tmp:
                prior = evidence.for_job("evidence").receipt(Path(tmp), exact=False)
            old = source_tree(run, prior, data)
            matches = compare_sources(old, local_tree(), names)
            if can_retire(run, pr, data, matches, evidence.jobs):
                found.append(dict(run=run["id"], head=run["head_sha"], action="Cancel Superseded",
                                  components=matches))
        except (Exception, SystemExit):
            continue  # Unknown status, source, receipt or job means keep it.
    return found


def pending(jobs, group, qualify, planner):
    by_name = {j["name"]: j for j in jobs}
    if planner not in by_name or by_name[planner]["status"] != "completed":
        return True
    if by_name[planner]["conclusion"] != "success":
        return False
    if planner.startswith("desktop-"):
        return False
    selected = [by_name.get(name) for name in suites(group, qualify)]
    if any(j and j["status"] == "completed" and j["conclusion"] != "success" for j in selected):
        return False
    return any(not j or j["status"] != "completed" for j in selected)


def await_existing(run, pr, data, group, planner, qualify, record):
    cutoff = time.monotonic() + WAIT_SECONDS[group]
    attempt = run["run_attempt"]
    interval = 12
    while run["status"] in ACTIVE:
        check(related(run, pr, data) and run["run_attempt"] == attempt, "Run identity changed")
        jobs = api(f"actions/runs/{run['id']}/attempts/{attempt}/jobs?per_page=100")["jobs"]
        if not pending(jobs, group, qualify, planner):
            break
        remaining = cutoff - time.monotonic()
        check(remaining > 0, "Bounded wait expired")
        if "await" not in record:
            record["await"] = "Await Existing"
            print(f"Await Existing · {group} · run {run['id']}", flush=True)
        time.sleep(min(interval, remaining))
        interval = min(45, interval * 2)
        run = api(f"actions/runs/{run['id']}")
    check(run["run_attempt"] == attempt, "Attempt changed during wait")
    return run


@lru_cache(maxsize=16)
def head_tree(sha):
    return remote_tree(api("git/commits/" + sha)["tree"]["sha"])


def candidate(runs, group, current):
    # A -> B -> A may still have an active A. Search prior work by
    # content, never past a failed attempt on the same inputs.
    for index, run in enumerate(runs):
        if index >= 4 and run["status"] not in ACTIVE:
            continue
        if compare_sources(head_tree(run["head_sha"]), current, [group])[group]:
            return run["id"]
    raise ValueError("Dependency or test inputs changed")


def successful_group(run, group, qualify):
    # This is a PR scheduling decision only. The release path still requires
    # a completed, successful full workflow. A failed sibling must not poison
    # already verified independent jobs while we wait for a different suite.
    if run["status"] in ACTIVE or run["status"] == "completed" and run["conclusion"] == "success":
        return True
    if (run["status"] != "completed" or run["conclusion"] != "failure" or run["run_attempt"] != 1
            or run["path"] != ".github/workflows/ci.yml" or group not in SUITES):
        return False
    response = api(f"actions/runs/{run['id']}/attempts/1/jobs?per_page=100")
    rows = response.get("jobs", [])
    jobs = {j["name"]: j for j in rows}
    if not rows or len(rows) != response.get("total_count") or len(jobs) != len(rows):
        return False
    if any(j["status"] != "completed" or j["run_id"] != run["id"] or j["run_attempt"] != 1
           or j["head_sha"] != run["head_sha"] or j["conclusion"] not in ("success", "skipped", "failure")
           for j in rows):
        return False
    required = {"evidence", *suites(group, qualify)}
    other = {name for g in SUITES if g != group for name in suites(g, True)}
    # A draft device failure is independent of a successful Cloud or desktop
    # job. Never use draft names to satisfy Android or ignore verifier failures.
    if group != "android":
        other.update(suites("android", development=True))
    failed = {j["name"] for j in rows if j["conclusion"] == "failure"}
    return (bool(failed) and failed <= other and
            all(jobs.get(name, {}).get("conclusion") == "success" for name in required))


def origin(run_id, pr, data, folder, group, wait=False, qualify=False):
    platform = data["platform"]
    job = f"desktop-{platform}" if platform else "evidence"
    run = api(f"actions/runs/{run_id}")
    check(run["id"] == run_id and related(run, pr, data), "Unrelated run")
    ancestor(run["head_sha"], pr["head"]["sha"])
    if wait and run["status"] in ACTIVE:
        # Compare content before waiting. A PR head can differ from its
        # synthetic merge, so this fast path may only decide to retest.
        old = head_tree(run["head_sha"])
        record = data["schedule"][group]
        check(compare_sources(old, local_tree(), [group])[group], "Dependency or test inputs changed")
        record["impact"] = "Not Affected"
        run = await_existing(run, pr, data, group, job, qualify, record)
    check(run["id"] == run_id and related(run, pr, data) and
          successful_group(run, group, qualify), "Unsuccessful predecessor")
    evidence = Evidence(run)
    prior = evidence.for_job(job).receipt(folder / "source", platform, exact=False)
    entries = source_tree(run, prior, data)
    include = closure(group)
    check(prior.get("schema") == SCHEMA and prior["environment"] == data["environment"]
          and prior["suites"][group] == data["suites"][group]
          and all(prior["inputs"].get(k) == v for k, v in data["inputs"].items() if category(k) in include),
          "Configuration, suite or environment changed")
    value = fingerprint(entries, group, prior["environment"])
    check(value == data["fingerprints"][group] == prior["fingerprints"][group], f"{group} dependencies changed")
    return evidence, prior


def validate(event, data, group, folder, pinned=None, *, qualify=False):
    """Validate the original files, including any earlier attempt, never a joined report."""
    pr = request(event, data)
    current = fingerprint(local_tree(), group, data["environment"])
    check(current == data["fingerprints"][group], "Changed inputs")
    run_id = pinned["run"] if pinned else data["schedule"][group]["run"]
    evidence, prior = origin(run_id, pr, data, folder / "previous", group, wait=not pinned, qualify=qualify)
    if group in prior.get("reused", {}):
        check(not pinned, "Expected original execution")
        pinned = prior["reused"][group]
        check(pinned["run"] < run_id, "Circular receipt")
        evidence, prior = origin(pinned["run"], pr, data, folder / "original", group)
    check(prior["mode"] in ("test", "incremental") and group not in prior.get("reused", {}), "Expected direct execution")
    source, tree = prior["commit"], prior["tree"]
    if data["platform"]:
        from desktop_evidence import verify_desktop
        value = verify_desktop(evidence.for_job("desktop-" + group), source, group, data["environment"],
                               folder / "results", tested_tree=tree)
    elif data["workflow"] != "ci":
        value = verify_web(evidence, data["workflow"], source, folder / "results")
    else:
        value = import_module("verify-ci").component(evidence, source, tree, folder / "results", group,
                                                    qualify=qualify)
    fresh = api(f"actions/runs/{evidence.run['id']}")
    check(fresh["run_attempt"] == evidence.attempt and fresh["head_sha"] == evidence.run["head_sha"]
          and successful_group(fresh, group, qualify), "Evidence was replaced or failed")
    check(evidence.downloaded, "Missing artifacts")
    proof = dict(run=evidence.run["id"], attempt=evidence.attempt, source=source, tree=tree,
                 head=evidence.run["head_sha"], fingerprint=current, artifacts=evidence.downloaded,
                 proof=identity(data["suites"][group], evidence.downloaded))
    check(not pinned or proof == pinned, "Evidence changed after verification")
    return proof, value


def decide(event, data):
    from concurrent.futures import ThreadPoolExecutor
    from cloud_evidence import channel_for
    pr = request(event, data)
    channel = channel_for("pull_request", {"pull_request": pr})
    qualify = pr["title"].startswith("[qualify-shards] ") or channel == "stable"
    development = False
    if pr.get("draft") and data["workflow"] == "ci" and not data["platform"]:
        from android_matrix import draft_android
        development = draft_android("pull_request", event, channel)
    record_inputs(data, qualify, development)
    data["reused"], data["required"], data["schedule"] = {}, {}, {}
    runs = predecessors(pr, data)
    data["retire"] = retire_candidates(runs, pr, data)
    scope = groups(data["workflow"], data["platform"])

    def resolve(group):
        record = data["schedule"][group] = {"action": "Run"}
        try:
            # A draft's separate device jobs never prove the continuous run.
            # The ready_for_review event must qualify the review commit, even
            # when it has exactly the same SHA as a previously tested draft.
            if group == "android":
                check(not pr.get("draft") and event.get("action") != "ready_for_review", "Fresh Android matrix required")
            check(runs, "First run on branch")
            check(not (group == "cloud" and pr["title"].startswith("[qualify-cloud-")), "Endurance requested")
            # Do not look past a newer failure, different base or unverified receipt.
            record["run"] = candidate(runs, group, local_tree())
            record["impact"] = "Not Affected"
            with tempfile.TemporaryDirectory() as temp:
                proof, _ = validate(event, data, group, Path(temp), qualify=group == "android" and qualify)
            record.update(impact="Not Affected", action="Reuse", run=proof["run"])
            data["reused"][group] = proof
        except (Exception, SystemExit) as exc:
            data["required"][group] = str(exc)[:160] if isinstance(exc, (ValueError, SystemExit)) else type(exc).__name__

    with ThreadPoolExecutor(max_workers=len(scope)) as pool:
        list(pool.map(resolve, scope))
    if data["reused"]:
        # A PR-only receipt is deliberately not interchangeable with a release receipt.
        data.update(mode="incremental", reason="Verified unchanged components against their original artifacts")
