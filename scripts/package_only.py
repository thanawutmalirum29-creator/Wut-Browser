"""Owner-approved packaging of 0.6.7 only. No test or upgrade pass is implied."""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

from android_versions import VERSION, CODE
from desktop_evidence import WEB_ARCHIVE, package_names, package_hashes
from merge_evidence import Evidence, REPO, api, check, digest, git, verify_run

BASE = "607be4a11d7f9854f90c4d05a12b580ecb5bb8e7"
TITLE = "[publish-stable-v0.6.7] Package video startup recovery for all Stable platforms"
IMAGE = "wut-cloud-host-0.6.7.docker.tar.gz"
PLATFORMS = ("linux", "windows", "cloud")


def source():
    sha = os.environ["GITHUB_SHA"]
    check((VERSION, CODE) == ("0.6.7", 43) and os.environ["GITHUB_REPOSITORY"] == REPO
          and os.environ["GITHUB_REF"] == "refs/heads/main" and git("rev-parse", "HEAD") == sha
          and git("log", "-1", "--format=%P") == BASE and git("log", "-1", "--format=%s") == TITLE,
          "Not the approved one-time 0.6.7 packaging commit")
    return {"source": sha, "tree": git("rev-parse", "HEAD^{tree}"), "version": VERSION, "code": CODE}


def contents(folder, platform):
    if platform != "cloud":
        return package_hashes(folder, platform)
    image = folder / IMAGE
    check(1_000_000 < image.stat().st_size <= 1024**3, "Invalid image size")
    return {IMAGE: digest(image)}


def package(platform):
    ctx = source()
    folder = Path("packaged")
    if platform != "cloud":
        folder.mkdir()
        for name in package_names(platform):
            shutil.copyfile(Path("desktop/dist") / name, folder / name)
        if platform == "linux":
            root = Path("web/dist")
            with ZipFile(folder / WEB_ARCHIVE, "x", ZIP_DEFLATED) as archive:
                for f in sorted(root.rglob("*")):
                    check(not f.is_symlink(), "Unexpected static symlink")
                    if f.is_file():
                        archive.write(f, f.relative_to(root).as_posix())
    receipt = dict(ctx, platform=platform, run=int(os.environ["GITHUB_RUN_ID"]),
                   attempt=int(os.environ["GITHUB_RUN_ATTEMPT"]), files=contents(folder, platform),
                   runner={k: os.environ[k] for k in ("ImageOS", "ImageVersion", "RUNNER_ARCH", "RUNNER_OS")})
    (folder / "build.json").write_text(json.dumps(receipt, indent=2) + "\n")


def stage():
    ctx = source()
    run_id = int(os.environ["EVIDENCE_RUN_ID"])
    run = api(f"actions/runs/{run_id}")
    verify_run(run, "ci", ctx["source"], "push")
    check(run["id"] == run_id and run["head_branch"] == "main"
          and run["run_attempt"] == int(os.environ["EVIDENCE_ATTEMPT"]), "Wrong packaging attempt")
    evidence = Evidence(run)
    dist = Path("distribution")
    dist.mkdir()
    packages = {}
    for platform in PLATFORMS:
        job = "package-067-" + platform
        owner = evidence.for_job(job)
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory)
            artifact = owner.download(job, src)
            receipt = json.loads((src / "build.json").read_text())
            expected = dict(ctx, platform=platform, run=run_id, attempt=owner.attempt,
                            files=contents(src, platform), runner=receipt["runner"])
            check(receipt == expected and all(receipt["runner"].values()), "Incorrect package source")
            for name, sha in expected["files"].items():
                check(not (dist / name).exists(), "Duplicate package")
                shutil.copyfile(src / name, dist / name)
                check(digest(dist / name) == sha, "Package digest mismatch")
            packages[platform] = dict(receipt, artifactId=artifact["id"], digest=artifact["digest"])
    report = dict(ctx, releaseChannel="stable", mainRunId=run_id, mainRunAttempt=run["run_attempt"],
                  mode="packaging_only", tests="not_run", signedUpgrade="not_run", cloudEndurance="not_run",
                  packages=packages, testScope="Packaging only by owner request. No app suites, timed Cloud Play or signed install-over run for this packaging commit. Earlier checks of app code are separate. PR #63 device suite passed 70, skipped 8 and failed 1 (split-pane button test, reproducible); owner explicitly waived this failure for this release.")
    (dist / "ci-evidence.json").write_text(json.dumps(report, indent=2) + "\n")
    # This binding records only the package producers, never a successful test suite.
    Path("checkpoint/tested.json").write_text(json.dumps([["ci", run_id, run["run_attempt"], ctx["source"], "push"]]))


if __name__ == "__main__":
    if sys.argv[1:] == ["stage"]:
        stage()
    elif len(sys.argv) == 2 and sys.argv[1] in PLATFORMS:
        package(sys.argv[1])
    else:
        raise SystemExit("Expected linux, windows, cloud or stage")
