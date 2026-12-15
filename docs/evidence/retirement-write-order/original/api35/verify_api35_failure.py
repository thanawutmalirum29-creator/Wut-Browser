"""Preserve and bind an actually failed lane; never substitute for qualification."""
from pathlib import Path
import datetime
import hashlib
import importlib
import json
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile

root = Path(__file__).resolve().parent
sys.path.insert(0, str(Path.cwd() / "scripts"))
import android_shards as shards
gate = shards.gate
read = lambda p: json.loads(Path(p).read_text())
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding = read(root / "source-binding.json")
assert subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() == binding["testedSource"]
assert subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip() == binding["tree"]
assert subprocess.check_output(["git", "show", "-s", "--format=%P", "HEAD"], text=True).strip().split() == binding["parents"]
assert not subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], text=True)
jobs = read(root / "jobs-api35-failed.json")
artifacts = read(root / "artifacts-api35-failed.json")
job = next(j for j in jobs["jobs"] if j["id"] == 152026052978)
item = next(a for a in artifacts["artifacts"] if a["id"] == 16810814777)
assert job["conclusion"] == "failure" and job["status"] == "completed"
archive = root / (item["name"] + ".zip")
evidence = root / item["name"]
assert archive.stat().st_size == item["size_in_bytes"] and "sha256:" + sha(archive) == item["digest"]
matched = 0
with zipfile.ZipFile(archive) as zipped:
    assert zipped.testzip() is None
    for info in zipped.infolist():
        if info.is_dir():
            continue
        local = evidence / info.filename
        assert local.resolve().is_relative_to(evidence.resolve())
        assert sha(local) == hashlib.sha256(zipped.read(info)).hexdigest(), info.filename
        matched += 1

parsed = root / "api35-failure-reparse"
parsed.mkdir(exist_ok=True)
process = subprocess.run([sys.executable, "scripts/parse-instrumentation.py",
    str(evidence / "instrumentation-raw.txt"), str(parsed / "android-tests.xml")], capture_output=True, text=True)
(parsed / "parser.log").write_text(process.stdout + process.stderr)
assert process.returncode == 1, "Original failing raw stream must remain failed"
assert read(parsed / "android-tests.json") == read(evidence / "android-tests.json")
def records(path):
    rows = []
    for case in ET.parse(path).getroot().iter("testcase"):
        rows.append((case.attrib, [(child.tag, child.attrib, child.text) for child in case]))
    return rows
assert records(parsed / "android-tests.xml") == records(evidence / "android-tests.xml")
actual = {(row[0]["classname"], row[0]["name"]) for row in records(evidence / "android-tests.xml")}
expected = set()
inventory = gate.source_cases(Path.cwd())
for klass, methods in gate.REGRESSION_CASES.items():
    available = {case for case in inventory if case[0] == "dev.wut.browser." + klass}
    if methods is not None:
        required = {("dev.wut.browser." + klass, method) for method in methods}
        assert required <= available
        available = required
    if klass == "IndependentSessionDeviceTest":
        available.discard(("dev.wut.browser." + klass, "matchedTwoFourEightMatricesRetainAllStoresWorkersAndDocuments"))
    expected.update(available)
selected = read(evidence / "selected-cases.json")
assert actual == expected == {(x["class"], x["method"]) for x in selected}
assert len(actual) == len(selected) == 40
shards.verify_inputs(evidence, "api35-regression", read(root / "verified-bundle.json"))
regression = read(evidence / "regression.json")
assert regression["source"] == binding["testedSource"] and regression["androidApi"] == 35
assert regression["systemImageMetadataSha256"] == sha(evidence / "emulator-image-package.xml")
assert regression["status"] == "failed" and regression["finishedStage"] == "focused-instrumentation"
try:
    gate.validate_api35_regression(evidence, binding["testedSource"], Path.cwd())
except SystemExit as error:
    rejected = str(error)
else:
    raise AssertionError("The unchanged release validator accepted a failed lane")
failure_rows = []
skip_rows = []
passed_store = []
for case in ET.parse(evidence / "android-tests.xml").getroot().iter("testcase"):
    row = dict(case.attrib)
    failure = case.find("failure")
    skipped = case.find("skipped")
    if failure is not None:
        row.update(message=failure.get("message"), stack=failure.text)
        failure_rows.append(row)
    elif skipped is not None:
        row.update(message=skipped.get("message"))
        skip_rows.append(row)
    elif "SessionStoreDeviceTest" in case.get("classname", ""):
        passed_store.append(row)
log = root / "api35-job-152026052978-original.log"
result = dict(status="failed-preserved-and-source-bound", run=49393004573, attempt=1,
    candidateHead=binding["candidateHead"], testedSource=binding["testedSource"], tree=binding["tree"],
    actualParents=binding["parents"], jobId=job["id"], completedAt=job["completed_at"],
    originalArtifact=dict(id=item["id"], name=item["name"], bytes=archive.stat().st_size,
        sha256=sha(archive), zipCrc=True, originalMembersMatched=matched),
    originalJobLog=dict(path=log.name, bytes=log.stat().st_size, sha256=sha(log)),
    rawInstrumentation=dict(summary=read(evidence / "android-tests.json"), parserExit=process.returncode,
        rawMatchesOriginalXmlAndSummary=True, sourceSelectedInventoryMatches=True),
    sharedInputsMatch=True, provider=shards.provider(evidence), regression=regression,
    failures=failure_rows, skips=skip_rows, passedStoreMethods=passed_store,
    unchangedReleaseValidatorRejected=rejected,
    finding="Both failing rendered-control lookups exhausted their original 45 s budget. Failure PNGs show the toolbar, while their XML omits Gaming/Menu descriptions; preceding same-lane captures contain the secure-save-error Snackbar. The first save exception is not recorded by the original generic catch.",
    scope="Evidence integrity and exact failed-method inventory only. No API35 qualification, no retry, no source edit, no relaxed predicate or timeout. Cause investigation remains open.",
    verifiedAtUTC=datetime.datetime.now(datetime.timezone.utc).isoformat())
(root / "api35-failure-verification.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
progress = read(root / "verification-in-progress.json")
progress.update(status="build_primary_shards_and_upgrades_verified; api35_failed; canonical_pending",
    api35Failure=result, androidQualificationPassed=False, releaseQualified=False,
    updatedAtUTC=result["verifiedAtUTC"])
(root / "verification-in-progress.json").write_text(json.dumps(progress, indent=2, ensure_ascii=False) + "\n")
print(json.dumps({k: result[k] for k in ["status", "originalArtifact", "rawInstrumentation", "provider", "unchangedReleaseValidatorRejected"]}))
