"""Read-only verification of the Download integration checkpoint.

This verifies recorded bytes and qualifications, never reruns browser tests and
never upgrades a failed full-suite report to a passed result.
"""
import hashlib
import json
from pathlib import Path, PurePosixPath
import zipfile

here = Path(__file__).resolve().parent
root = here.parents[3]
digest = lambda data: hashlib.sha256(data).hexdigest()
manifest = json.loads((here / "manifest.json").read_text())
for item in manifest["files"]:
    path = PurePosixPath(item["path"])
    assert not path.is_absolute() and ".." not in path.parts
    data = (here / item["path"]).read_bytes()
    assert len(data) == item["bytes"] and digest(data) == item["sha256"], item["path"]
proof = json.loads((here / "source-bound-proof.json").read_text())
for item in proof["currentSource"] + proof["unchangedPriorClosure"]:
    data = (root / item["path"]).read_bytes()
    assert len(data) == item["bytes"] and digest(data) == item["sha256"], item["path"]
for archive in proof["historicalSourceArchives"]:
    with zipfile.ZipFile(here / archive["path"]) as bundle:
        assert bundle.testzip() is None
        names = bundle.namelist()
        assert len(names) == len(set(names))
        for info in bundle.infolist():
            path = PurePosixPath(info.filename)
            assert not path.is_absolute() and ".." not in path.parts
            assert (info.external_attr >> 16) & 0o170000 != 0o120000
        archived = json.loads(bundle.read("manifest.json"))
        files = archived.get("files", archived.get("sourceFiles"))
        assert files and set(names) == {item["path"] for item in files} | {"manifest.json"}
        for item in files:
            data = bundle.read(item["path"])
            assert len(data) == item["bytes"] and digest(data) == item["sha256"]
for name, status, count in [
    ("host-original-contract.json", "passed", 33),
    ("host-decoded-contract.json", "passed", 16),
    ("history/first-full-271.json", "failed", 271),
    ("history/reopen-full-178.json", "failed", 178),
    ("history/dom-receipt-full-384.json", "failed", 384),
    ("targeted-retry-107.json", "passed", 107),
]:
    raw = json.loads((here / name).read_text())
    assert raw["status"] == status and raw["assertions"] == count, name
for name, base in [
    ("host-original-contract.json", root / "web/experiments/download-manager"),
    ("host-decoded-contract.json", root / "web"),
]:
    for path, expected in json.loads((here / name).read_text())["hashes"].items():
        assert digest((base / path).read_bytes()) == expected, path
full = json.loads((here / "history/dom-receipt-full-384.json").read_text())
targeted = json.loads((here / "targeted-retry-107.json").read_text())
assert full["candidate"]["files"] == targeted["candidate"]["files"]
assert len(targeted["candidate"]["files"]) == 61
assert targeted["candidate"]["manifest"]["build"] == "15b86338429cde467b7b5721"
for row in full["engines"]:
    assert row["status"] == "failed" and row["update"]["status"] == "passed"
    assert row["ui"]["reopenedReceipt"]["workerId"] != row["ui"]["actualV2Receipt"]["workerId"]
    assert row["offline"]["hostStopped"] and row["offline"]["fromServiceWorker"]
    observation = row["closeObservation"]
    assert observation["innerText"] == "" and observation["detailsOpen"] is False
    closed = json.loads(observation["textContent"])
    assert closed["closed"] and closed["entries"] == []
for row in targeted["engines"]:
    assert row["status"] == "passed" and row["assertions"] == 29
    assert row["pageErrors"] == row["offOriginRequests"] == []
    assert [request["status"] for request in row["preparationRequests"]] == [200]
    requests = [request for request in row["requests"] if request["path"] == row["cacheEviction"]["path"]]
    assert [request["status"] for request in requests] == [200, 503, 200]
    assert [request["status"] for request in requests if request["sequence"] > row["navigationStart"]] == [503, 200]
assert proof["fullPublishedSourceCI"] == "required-not-yet-qualified"
print(json.dumps({"status": "recorded-evidence-and-source-verified", "artifactFiles": len(manifest["files"]), "currentSourceFiles": len(proof["currentSource"]), "fullLocalSuite": "FAILED384-preserved", "targetedRetry": "PASS107-only", "browserTestsRunByVerifier": 0}, indent=2))
