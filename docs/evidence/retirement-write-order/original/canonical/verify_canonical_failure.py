"""Bind an incomplete canonical original without turning it into qualification."""
from pathlib import Path
import datetime
import hashlib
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
jobs = read(root / "jobs-canonical-failed.json")
artifacts = read(root / "artifacts-canonical-failed.json")
job = next(j for j in jobs["jobs"] if j["id"] == 152026053497)
item = next(a for a in artifacts["artifacts"] if a["id"] == 16811373429)
assert job["conclusion"] == "failure" and job["status"] == "completed"
archive = root / (item["name"] + ".zip")
extracted = root / item["name"]
evidence = extracted / "evidence"
assert archive.stat().st_size == item["size_in_bytes"] and "sha256:" + sha(archive) == item["digest"]
matched = 0
with zipfile.ZipFile(archive) as zipped:
    assert zipped.testzip() is None
    for info in zipped.infolist():
        if info.is_dir():
            continue
        local = extracted / info.filename
        assert local.resolve().is_relative_to(extracted.resolve())
        assert sha(local) == hashlib.sha256(zipped.read(info)).hexdigest(), info.filename
        matched += 1
parsed = root / "canonical-failure-reparse"
parsed.mkdir(exist_ok=True)
process = subprocess.run([sys.executable, "scripts/parse-instrumentation.py",
    str(evidence / "instrumentation-raw.txt"), str(parsed / "android-tests.xml")], capture_output=True, text=True)
(parsed / "parser.log").write_text(process.stdout + process.stderr)
assert process.returncode == 1
assert read(parsed / "android-tests.json") == read(evidence / "android-tests.json")
def records(path):
    return [(case.attrib, [(child.tag, child.attrib, child.text) for child in case])
            for case in ET.parse(path).getroot().iter("testcase")]
assert records(parsed / "android-tests.xml") == records(evidence / "android-tests.xml")
recorded = records(evidence / "android-tests.xml")
actual = {(row[0]["classname"], row[0]["name"]) for row in recorded if row[0]["classname"] != "runner"}
inventory = gate.source_cases(Path.cwd())
assert len(actual) == 32 and actual < inventory and len(inventory) == 66
bundle = read(root / "verified-bundle.json")
assert read(evidence / "build-inputs.json") == bundle
assert read(evidence / "network-fixture-pki.json") == bundle["manifest"]["fixture"]
assert gate.candidate_hashes(evidence) == bundle["manifest"]["variants"]["fixture"]["sha256"]
device = read(evidence / "device-run.json")
assert device["source"] == binding["testedSource"] and device["androidApi"] == 37
assert device["systemImageMetadataSha256"] == sha(evidence / "emulator-image-package.xml")
assert device["status"] == "failed" and device["finishedStage"] == "full-suite" and device["exitCode"] == 124
try:
    gate.validate_evidence(evidence, binding["testedSource"], Path.cwd())
except SystemExit as error:
    rejected = str(error)
else:
    raise AssertionError("The unchanged release validator accepted an incomplete lane")
log = root / "canonical-job-152026053497-original.log"
result = dict(status="incomplete-failure-preserved-and-source-bound", run=49393004573, attempt=1,
    candidateHead=binding["candidateHead"], testedSource=binding["testedSource"], tree=binding["tree"],
    actualParents=binding["parents"], jobId=job["id"], completedAt=job["completed_at"],
    originalArtifact=dict(id=item["id"], name=item["name"], bytes=archive.stat().st_size,
        sha256=sha(archive), zipCrc=True, originalMembersMatched=matched),
    originalJobLog=dict(path=log.name, bytes=log.stat().st_size, sha256=sha(log)),
    rawInstrumentation=dict(summary=read(evidence / "android-tests.json"), parserExit=process.returncode,
        rawMatchesOriginalXmlAndSummary=True, completedSourceMethodCount=len(actual), sourceMethodCount=len(inventory),
        incompleteMethod="dev.wut.browser.NetworkDeviceTest.failedHttpSubresourceRetainsThePageAndSanitizesItsIssue"),
    sharedBuildBundleCandidateApkAndTlsMatch=True, provider=shards.provider(evidence), device=device,
    unchangedReleaseValidatorRejected=rejected,
    observation="The unchanged 1200-second full-suite command ended124. The raw instrumentation lacks runner completion and retains one unfinished method. Later logcat messages during failure collection show further device execution, which is not added to the qualifying raw method inventory. No canonical upgrade stage ran.",
    scope="Original incomplete evidence integrity only. The independent shard/upgrades cannot replace this failed canonical gate. No rerun, source edit or timeout change.",
    verifiedAtUTC=datetime.datetime.now(datetime.timezone.utc).isoformat())
(root / "canonical-failure-verification.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
progress = read(root / "verification-in-progress.json")
progress.update(status="build_primary_shards_and_upgrades_verified; api35_failed; canonical_incomplete_1200s",
    canonicalFailure=result, androidQualificationPassed=False, releaseQualified=False,
    updatedAtUTC=result["verifiedAtUTC"])
(root / "verification-in-progress.json").write_text(json.dumps(progress, indent=2, ensure_ascii=False) + "\n")
print(json.dumps({k: result[k] for k in ["status", "originalArtifact", "rawInstrumentation", "provider", "unchangedReleaseValidatorRejected"]}))
