"""Validate a single unpublished draft and every uploaded digest before publication."""
import json
import os
from pathlib import Path
import subprocess
import sys

from android_versions import CODE, VERSION
from apk_delta import MANIFEST, VARIANTS, filename
from desktop_evidence import WEB_ARCHIVE, package_names
from merge_evidence import REPO, check, digest, one

TAG = "v" + VERSION


def drafts_and_releases():
    data = subprocess.check_output(
        ["gh", "api", "--paginate", "--slurp", f"repos/{REPO}/releases?per_page=100"], timeout=90)
    return [item for page in json.loads(data) for item in page if item["tag_name"] == TAG]


def verify_draft(releases, sha, expected):
    release = one(releases, TAG)
    check(release["tag_name"] == TAG and release["target_commitish"] == sha and release["draft"] is True,
          "Expected one unpublished release for this exact source")
    assets = release["assets"]
    check(len(assets) == len(expected) and all(a["state"] == "uploaded" and a["size"] > 0 for a in assets)
          and {a["name"]: a["digest"] for a in assets} == expected, "Incomplete or changed release assets")
    check(type(release["id"]) is int and release["id"] > 0, "Invalid release id")
    return release["id"]


def inventory(directory, *, package_only=False):
    expected = set(package_names("windows") + package_names("linux") + [
        *(f"wut-browser-{VERSION}-{abi}.apk.zip" for abi in ("arm64-v8a", "armeabi-v7a", "x86", "x86_64")),
        MANIFEST, *(filename(abi) for abi in VARIANTS),
        "wut-update.json", "desktop-update.json", "ci-evidence.json", "SHA256SUMS", WEB_ARCHIVE, f"wut-browser-{VERSION}.apk",
        f"wut-cloud-{VERSION}.zip", f"wut-cloud-host-{VERSION}.docker.tar.gz", "RELEASE_NOTES.md",
        "signed-upgrade.json", "signed-upgrade-evidence.zip", "apk-signature.txt", "version-and-signer-continuity.json",
        "production-network-security.json", "controlled-device-evidence.zip", "release-build-reports.zip",
    ])
    if package_only:
        check((VERSION, CODE) == ("0.5.7", 33), "Packaging exception is restricted to 0.5.7")
        expected -= {"signed-upgrade.json", "signed-upgrade-evidence.zip", "controlled-device-evidence.zip",
                     "release-build-reports.zip"}
    files = list(directory.iterdir())
    check({p.name for p in files} == expected and all(p.is_file() and not p.is_symlink() and p.stat().st_size for p in files),
          "Unexpected or incomplete distribution")
    return {p.name: "sha256:" + digest(p) for p in files}


def main():
    check(os.environ["GITHUB_REPOSITORY"] == REPO and os.environ["GITHUB_REF"] == "refs/heads/main"
          and os.environ["RELEASE_TAG"] == TAG, "Wrong release context")
    matches = drafts_and_releases()
    if sys.argv[1:] == ["--check-new"]:
        check(not matches, "A release or draft already exists for this version. Review it before continuing.")
    elif sys.argv[1:] == ["--check-draft"]:
        print(verify_draft(matches, os.environ["RELEASE_SOURCE_SHA"], inventory(Path("distribution"))))
    else:
        raise SystemExit("Expected --check-new or --check-draft")


if __name__ == "__main__":
    main()
