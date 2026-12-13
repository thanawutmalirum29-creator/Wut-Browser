"""Build manifest for disposable instrumentation. No key material is exported."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

from android_versions import BASELINE_SOURCE, BASELINE_VERSION, BASELINE_CODE, VERSION, CODE, NEXT_CODE
from merge_evidence import Evidence, api, check, digest, git, REPO

ROOT = Path("app/build/device-inputs")
OUTPUT = Path("app/build/outputs/apk")
APP = "app-debug.apk"
TEST = "app-debug-androidTest.apk"
META = "output-metadata.json"
PKI = "assets/network-fixtures/provenance.json"
PRODUCTION = "ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71"


def variants(source):
    # source, version, code, fixture trust, instrumentation
    return {
        "plain": (source, VERSION, CODE, False, True),
        "plain-next": (source, VERSION, NEXT_CODE, False, False),
        "published": (BASELINE_SOURCE, BASELINE_VERSION, BASELINE_CODE, False, True),
        "fixture": (source, VERSION, CODE, True, True),
        "fixture-next": (source, VERSION, NEXT_CODE, True, False),
    }


def tool(name, *args):
    path = Path(os.environ["ANDROID_HOME"], "build-tools/36.0.0", name)
    return subprocess.check_output([path, *args], text=True)


def signer(path):
    output = tool("apksigner", "verify", "--print-certs", path)
    values = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$", output, re.M)
    check(len(values) == 1 and values[0] != PRODUCTION, "Expected a single disposable signer")
    return values[0]


def fixture_record(app, test):
    with zipfile.ZipFile(app) as archive:
        ca = archive.read("res/raw/wut_network_fixture_ca.pem")
    cert = subprocess.check_output(["openssl", "x509", "-outform", "DER"], input=ca)
    with zipfile.ZipFile(test) as archive, tempfile.TemporaryDirectory() as folder:
        provenance = json.loads(archive.read(PKI))
        check(provenance["privateCaKeysRetained"] is False and
              provenance["caSha256"]["trusted"] == hashlib.sha256(cert).hexdigest() and
              provenance["caSha256"]["trusted"] != provenance["caSha256"]["untrusted"],
              "Wrong loopback CA provenance")
        for label in ("trusted", "untrusted"):
            chain = archive.read(f"assets/network-fixtures/{label}-chain.pem")
            leaf, root = chain.split(b"-----END CERTIFICATE-----", 1)
            leaf += b"-----END CERTIFICATE-----\n"
            root = subprocess.check_output(["openssl", "x509", "-outform", "DER"], input=root)
            check(hashlib.sha256(root).hexdigest() == provenance["caSha256"][label], "Fixture CA mismatch")
            ca_file = Path(folder, "ca.pem")
            ca_file.write_bytes(ca)
            if label == "trusted":
                subprocess.check_output(["openssl", "verify", "-verify_hostname", "localhost",
                                         "-CAfile", ca_file], input=leaf)
            subprocess.check_output(["openssl", "x509", "-checkend", "3600", "-noout"], input=leaf)
            key = archive.read(f"assets/network-fixtures/{label}-key.der")
            check(subprocess.check_output(["openssl", "pkey", "-inform", "DER", "-pubout"], input=key) ==
                  subprocess.check_output(["openssl", "x509", "-pubkey", "-noout"], input=leaf),
                  "Fixture server key mismatch")
    return provenance


def capture(name, source):
    folder = ROOT / name
    folder.mkdir(parents=True, exist_ok=False)
    apk = Path(source) / OUTPUT
    for filename in (APP, META):
        shutil.copyfile(apk / "debug" / filename, folder / filename)
    if variants(git("rev-parse", "HEAD"))[name][-1]:
        shutil.copyfile(apk / "androidTest/debug" / TEST, folder / TEST)


def describe(source, tree, run, attempt):
    manifest = dict(repository=REPO, source=source, tree=tree, run=run, attempt=attempt,
                    tools="36.0.0", buildType="debug", variants={})
    signers = set()
    for name, (sha, version, code, fixture, instrument) in variants(source).items():
        folder = ROOT / name
        files = {APP, META, TEST} if instrument else {APP, META}
        check({f.name for f in folder.iterdir()} == files, f"Unexpected inputs in {name}")
        app = folder / APP
        meta = json.loads((folder / META).read_text())
        check(meta["applicationId"] == "dev.wut.browser" and meta["variantName"] == "debug" and
              [(e["versionName"], e["versionCode"], e["outputFile"]) for e in meta["elements"]]
              == [(version, code, APP)], f"Wrong {name} build metadata")
        info = tool("aapt", "dump", "badging", app)
        check(f"package: name='dev.wut.browser' versionCode='{code}' versionName='{version}'" in info
              and "application-debuggable" in info, f"Wrong {name} APK")
        signers.add(signer(app))
        options = []
        if instrument:
            test = folder / TEST
            signers.add(signer(test))
            check("package: name='dev.wut.browser.test'" in tool("aapt", "dump", "badging", test),
                  "Wrong instrumentation package")
            options = ["--test-apk", test]
        subprocess.check_output(["python3", "scripts/verify-network-fixture-packaging.py", app,
                                 "--expect-fixtures", "yes" if fixture else "no", *options])
        manifest["variants"][name] = dict(source=sha, version=version, code=code, fixtures=fixture,
                                          sha256={f: digest(folder / f) for f in sorted(files)})
    check(len(signers) == 1, "All install-r variants must use the same debug signer")
    manifest["signer"] = signers.pop()
    manifest["fixture"] = fixture_record(ROOT / "fixture" / APP, ROOT / "fixture" / TEST)
    with zipfile.ZipFile(ROOT / "fixture" / APP) as first, zipfile.ZipFile(ROOT / "fixture-next" / APP) as second:
        ca = "res/raw/wut_network_fixture_ca.pem"
        check(first.read(ca) == second.read(ca), "Fixture CA rotated between upgrades")
    return manifest


def install(name):
    folder = ROOT / name
    data = json.loads((ROOT / "manifest.json").read_text())
    files = data["variants"][name]["sha256"]
    for filename, expected in files.items():
        check(digest(folder / filename) == expected, "Changed APK input")
        target = OUTPUT / ("androidTest/debug" if filename == TEST else "debug") / filename
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(folder / filename, target)
    if name == "fixture":
        pki = Path("app/build/generated/networkFixtures/testAssets/network-fixtures/provenance.json")
        pki.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(folder / TEST) as archive:
            pki.write_bytes(archive.read(PKI))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("op", choices=("capture", "seal", "fetch", "install"))
    parser.add_argument("name", nargs="?")
    parser.add_argument("directory", nargs="?", default=".")
    args = parser.parse_args()
    if args.op == "capture":
        return capture(args.name, args.directory)
    if args.op == "install":
        return install(args.name)
    source, tree = git("rev-parse", "HEAD", "HEAD^{tree}").splitlines()
    check(source == os.environ["GITHUB_SHA"] and os.environ["GITHUB_REPOSITORY"] == REPO,
          "Wrong Android build source")
    run = int(os.environ["GITHUB_RUN_ID"])
    attempt = int(os.environ["GITHUB_RUN_ATTEMPT"])
    path = ROOT / "manifest.json"
    if args.op == "seal":
        path.write_text(json.dumps(describe(source, tree, run, attempt), sort_keys=True, indent=2))
        return
    current = api(f"actions/runs/{run}")
    check(current["id"] == run and current["run_attempt"] == attempt and
          current["repository"]["full_name"] == REPO and current["path"] == ".github/workflows/ci.yml",
          "Wrong workflow for device bundle")
    # Preserve the successful build attempt when GitHub retries only failed jobs.
    build_attempt = int(os.environ["WUT_BUILD_ATTEMPT"])
    check(1 <= build_attempt <= attempt, "Invalid input attempt")
    evidence = Evidence(dict(current, run_attempt=build_attempt))
    evidence.require_steps("build", ["Prepare immutable device inputs", "Upload device inputs"])
    item = evidence.download("android-inputs", ROOT)
    check(item["digest"] == "sha256:" + os.environ["WUT_BUILD_DIGEST"].removeprefix("sha256:"), "Unexpected input archive")
    manifest = json.loads(path.read_text())
    check(manifest == describe(source, tree, run, build_attempt), "Inconsistent APK manifest")
    out = Path(args.directory)
    out.mkdir(parents=True, exist_ok=True)
    (out / "build-inputs.json").write_text(json.dumps(dict(manifest=manifest, artifactId=item["id"],
                                                         digest=item["digest"]), indent=2))


if __name__ == "__main__":
    main()
