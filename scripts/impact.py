"""PR-only component reuse. A component decision cannot certify a release."""
from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
import re
import tempfile
import time
from urllib.parse import quote

from merge_evidence import Evidence, REPO, api, check, git, verify_web

# Reverse dependencies, including consumers of synced assets and test fixtures.
# Root build scripts, workflow definitions and unclassified files are universal.
DEPS = {
    "native": ("core", "android-host"),
    "core": (),
    "android-host": ("protocol", "receiver"),
    "receiver": ("protocol",),
    "protocol": (),
    "web": ("web-runtime", "receiver", "gateway", "cloud-runtime"),
    "web-runtime": (),
    "web-experiments": ("web-runtime",),
    "windows": ("desktop",),
    "linux": ("desktop",),
    "desktop": ("web", "supervisor", "gateway"),
    "gateway": ("protocol", "cloud-runtime"),
    "cloud-runtime": ("protocol", "receiver"),
    "supervisor": ("cloud-runtime",),
    "provider": ("supervisor",),
    "docker": ("supervisor", "gateway", "web-runtime"),
    "android": ("native",),
    # The network test loads a real Web distribution and supervised Desktop host.
    "cloud": ("web", "desktop", "docker", "provider"),
    "release": ("android", "cloud", "windows", "linux", "web-experiments")
}


def category(path):
    if path.startswith("app/src/main/assets/cloud/"):
        return "receiver"
    if path.startswith("app/"):
        return "android-host" if "/host/" in path or "CloudHost" in path else "native"
    if path.startswith("core/"):
        return "core"
    if path.startswith("gradle/") or path in ("gradlew", "gradlew.bat", "gradle.properties",
                                               "build.gradle.kts", "settings.gradle.kts"):
        return "native"
    if path.startswith("cloud/public/"):
        return "protocol" if path.endswith("/protocol.mjs") else "gateway"
    if path.startswith("cloud/controller/"):
        return "provider"
    if path.startswith(("cloud/deploy/", "cloud/Dockerfile", "cloud/compose.", "cloud/install-")):
        return "docker"
    if path.startswith("cloud/"):
        return "protocol" if path in ("cloud/control.mjs", "cloud/runtime.mjs") else "cloud-runtime"
    if path.startswith(("web/experiments/", "web/public/runtime/", "web/src/runtime/", "web/package")):
        return "web-runtime"
    if path.startswith(("web/", "extensions/")):
        return "web"
    if path.startswith(("desktop/host/", "desktop/supervisor/", "desktop/package")):
        return "supervisor"
    if path.startswith("desktop/"):
        if path.endswith((".nsh", ".nsi")) or path == "desktop/test/portable.cjs":
            return "windows"
        return "desktop"
    if path.startswith("docs/") and path != "docs/RELEASE_NOTES.md":
        return "documentation"
    return "*"


def closure(group):
    return {group, "*"}.union(*(closure(name) for name in DEPS[group]))


def local_tree():
    entries = {}
    for row in git("ls-tree", "-rz", "HEAD").rstrip("\0").split("\0"):
        meta, path = row.split("\t", 1)
        entries[path] = meta
    return entries


def remote_tree(tree):
    data = api(f"git/trees/{tree}?recursive=1")
    check(data.get("truncated") is False and data["sha"] == tree, "Incomplete Git tree")
    rows = [r for r in data["tree"] if r["type"] != "tree"]
    entries = {r["path"]: f"{r['mode']} {r['type']} {r['sha']}" for r in rows}
    check(entries and len(entries) == len(rows), "Duplicate or empty tree")
    return entries


def fingerprint(entries, group, env):
    include = closure(group)
    rows = sorted((name, oid) for name, oid in entries.items() if category(name) in include)
    check(rows and env, "Missing environment or component")
    return sha256(json.dumps([group, rows, env], sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def groups(workflow, platform):
    return (platform,) if platform else (("android", "cloud") if workflow == "ci" else (workflow,))


def request(event, data):
    pr = event["pull_request"]
    check(data["repository"] == REPO and pr["head"]["repo"]["full_name"] == pr["base"]["repo"]["full_name"] == REPO
          and data["pr"] == pr["number"] and pr["base"]["ref"] == "main", "External or ambiguous PR")
    check(git("rev-parse", "HEAD^1", "HEAD^2").splitlines() == [data["before"], pr["head"]["sha"]],
          "PR checkout does not match merge parents")
    return pr


def latest(pr, data):
    branch = quote(pr["head"]["ref"], safe="")
    endpoint = f"actions/workflows/{data['workflow']}.yml/runs?event=pull_request&branch={branch}&per_page=100"
    # New pushes never cancel independent work. Give a nearly finished predecessor
    # a chance to upload its results, then assess already completed jobs.
    runs = api(endpoint)["workflow_runs"]
    ids = [r["id"] for r in runs if r["id"] < data["run"]]
    check(ids, "First run on branch")
    return max(ids)


def origin(run_id, pr, data, folder, group, wait=False):
    flow, platform = data["workflow"], data["platform"]
    job = f"desktop-{platform}" if platform else "evidence"
    for retry in range(3 if wait else 1):
        run = api(f"actions/runs/{run_id}")
        check(run["id"] == run_id < data["run"] and run["path"] == f".github/workflows/{flow}.yml"
              and run["event"] == "pull_request" and run["head_branch"] == pr["head"]["ref"] and
              run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO and
              [p["number"] for p in run["pull_requests"]] == [pr["number"]], "Unrelated run")
        evidence = Evidence(run)
        if retry == 2 or run["status"] == "completed" or not wait:
            break
        relevant = {"android": ("device-", "build"), "cloud": ("cloud-",)}.get(group, (job,) if platform else ("",))
        if not any(j["name"].startswith((*relevant, job)) and j["status"] != "completed" for j in evidence.jobs):
            break
        time.sleep(12)
    check(run["status"] in ("completed", "in_progress"), "Unusable predecessor")
    if run["head_sha"] != pr["head"]["sha"]:
        delta = api(f"compare/{run['head_sha']}...{pr['head']['sha']}?per_page=1")
        check(delta["status"] == "ahead" and delta["merge_base_commit"]["sha"] == run["head_sha"],
              "Previous PR head is not an ancestor")
    prior = evidence.for_job(job).receipt(folder / "source", platform)
    check(prior["pr"] == pr["number"] and prior["before"] == data["before"] and prior["workflow"] == flow
          and prior["environment"] == data["environment"] and re.fullmatch("[0-9a-f]{40}", prior["commit"]),
          "PR base, platform or environment changed")
    commit = api("git/commits/" + prior["commit"])
    check(commit["tree"]["sha"] == prior["tree"] and
          [p["sha"] for p in commit["parents"]] == [data["before"], run["head_sha"]], "Wrong tested merge")
    value = fingerprint(remote_tree(prior["tree"]), group, prior["environment"])
    check(value == data["fingerprints"][group] == prior["fingerprints"][group], f"{group} dependencies changed")
    return evidence, prior


def validate(event, data, group, folder, pinned=None, *, qualify=False):
    """Validate the original files, including any earlier attempt, never a joined report."""
    pr = request(event, data)
    current = fingerprint(local_tree(), group, data["environment"])
    check(current == data["fingerprints"][group], "Changed inputs")
    run_id = pinned["run"] if pinned else latest(pr, data)
    evidence, prior = origin(run_id, pr, data, folder / "previous", group, wait=not pinned)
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
    proof = dict(run=evidence.run["id"], attempt=evidence.attempt, source=source, tree=tree,
                 head=evidence.run["head_sha"], fingerprint=current, artifacts=evidence.downloaded)
    check(not pinned or proof == pinned, "Evidence changed after verification")
    return proof, value


def decide(event, data):
    scope = groups(data["workflow"], data["platform"])
    entries = local_tree()
    data["fingerprints"] = {g: fingerprint(entries, g, data["environment"]) for g in scope}
    data["reused"], data["required"] = {}, {}
    pr = request(event, data)
    for group in scope:
        try:
            shadow = group == "android" and pr["title"].startswith("[qualify-shards] ")
            check(not (group == "cloud" and pr["title"].startswith("[qualify-cloud-")), "Endurance requested")
            with tempfile.TemporaryDirectory() as temp:
                proof, _ = validate(event, data, group, Path(temp), qualify=shadow)
            data["reused"][group] = proof
        except (Exception, SystemExit) as exc:
            data["required"][group] = str(exc)[:160] if isinstance(exc, (ValueError, SystemExit)) else type(exc).__name__
    if data["reused"]:
        # A PR-only receipt is deliberately not interchangeable with a release receipt.
        data.update(mode="incremental", reason="Verified unchanged components against their original artifacts")

