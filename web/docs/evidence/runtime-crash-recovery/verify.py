"""Read-only local evidence verification; no browsers, network, or signals."""
from pathlib import Path, PurePosixPath
import hashlib
import json
import zipfile

ROOT = Path(__file__).resolve().parent


def load(path):
    return json.loads((ROOT / path).read_text())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


manifest = load("manifest.json")
assert len(manifest["files"]) == len({entry["path"] for entry in manifest["files"]})
for entry in manifest["files"]:
    relative = PurePosixPath(entry["path"])
    assert not relative.is_absolute() and ".." not in relative.parts
    path = ROOT / entry["path"]
    assert path.is_file() and not path.is_symlink()
    assert path.stat().st_size == entry["bytes"]
    assert digest(path) == entry["sha256"], entry["path"]

proof = load("proof.json")
old = load("history/first/report.json")
new = load("qualified/report.json")
assert (old["status"], old["assertions"]) == ("failed", 62)
assert (new["status"], new["assertions"]) == ("passed", 78)
assert digest(ROOT / proof["originalAttempt"]["path"]) == proof["originalAttempt"]["sha256"]
assert digest(ROOT / proof["qualifiedAttempt"]["path"]) == proof["qualifiedAttempt"]["sha256"]
assert new["errors"] == [] and new["actualForcedExitCompleted"]
assert new["sources"] == proof["executedInputs"]
assert old["distribution"] == new["distribution"]
assert len(new["distribution"]["files"]) == 54
assert new["distribution"]["shell"] == "f1a18ac265fb3e88b4ef7626"

for report in [old, new]:
    assert len(report["processes"]) == 2
    before, after = report["processes"]
    assert before["exit"]["signal"] == "SIGKILL" and before["exit"]["code"] is None
    assert len(before["signals"]) == 1 and before["signals"][0]["value"] == "SIGKILL"
    assert after["signals"] == [] and after["exit"]["code"] == 0 and after["exit"]["signal"] is None
    assert before["cleanup"] == after["cleanup"] == []
    assert before["disconnected"] and after["disconnected"]
    assert before["args"] == after["args"] and before["executable"] == after["executable"]
    assert before["identities"][0]["profile"] == after["identities"][0]["profile"]
    assert (before["pid"], before["identities"][0]["startTicks"]) != (after["pid"], after["identities"][0]["startTicks"])
    for process in report["processes"]:
        assert all("no-sandbox" not in arg and "disable-web-security" not in arg and "ignore-certificate" not in arg for arg in process["args"])
        for identity in process["identities"]:
            assert identity["pid"] == process["pid"] and identity["ppid"] == process["ownerNodePid"]
            assert identity["executable"] == process["executable"]
            assert identity["argv"] == [process["executable"], *process["args"]]
            assert identity["startTicks"] == process["identities"][0]["startTicks"]
            assert "--user-data-dir=" + identity["profile"] in process["args"]
    assert report["disposableProfileRemoved"]

expected = load("qualified/acknowledged-before-signal.json")
actual = load("qualified/recovered-native-data.json")
assert actual["rows"] == expected["rows"] and len(actual["rows"]) == 2
assert actual["installed"] == expected["installed"]
assert actual["vfs"] == expected["vfs"] == load("qualified/recovered-vfs-metadata.json")
assert actual["file"] == expected["file"] == load("qualified/recovered-opfs-file.json")
assert bytes(actual["file"]["bytes"]) == bytes(range(256)) == (ROOT / "qualified/owned-save-input.bin").read_bytes()
assert actual["file"]["sha256"] == hashlib.sha256(bytes(range(256))).hexdigest()
assert actual["vfs"]["meta"][0]["backend"] == "opfs"
pre = load("qualified/pre-crash-native-observations.json")
post = load("qualified/post-recovery-native-observations.json")
assert pre["lab"]["workers"] == [] and len(post["lab"]["workers"]) == 1
worker = post["lab"]["workers"][0]
assert worker["terminateCalls"] == 1
assert [event["type"] for event in worker["messages"]] == ["prepared", "started", "result"]
assert all(event["trusted"] for event in worker["messages"])
assert worker["messages"][-1]["status"] == "completed"
for database, scope, count in [("wut-owned-runtime-library-v1", "lab", 4), ("wut-web-local-files", "parent", 3)]:
    transactions = [event for event in pre[scope]["storage"] if event["database"] == database and event["mode"] == "readwrite"]
    assert len(transactions) == count and all(event["result"] == "complete" and event["trusted"] for event in transactions)
    if scope == "parent":
        assert all(event["durability"] == "strict" for event in transactions)
assert new["recoveryUiObservations"][1]["state"]["nativeFieldsetDisabled"] is True
assert new["recoveryUiObservations"][1]["state"]["files"] == []
assert new["recoveryUiObservations"][2]["state"]["nativeFieldsetDisabled"] is False
assert len(new["recoveryUiObservations"][2]["state"]["files"]) == 1
assert all(context["pageErrors"] == [] and context["offOriginRequests"] == [] and not any(event["type"] == "error" for event in context["console"]) for context in new["contexts"])

for archive in ["review/first-attempt-source.zip", "review/qualified-test-source.zip"]:
    with zipfile.ZipFile(ROOT / archive) as source:
        assert source.testzip() is None
        assert len(source.namelist()) == len(set(source.namelist()))
        assert all(not PurePosixPath(name).is_absolute() and ".." not in PurePosixPath(name).parts for name in source.namelist())
        if archive.endswith("qualified-test-source.zip"):
            for path, expected_digest in proof["executedInputs"].items():
                assert hashlib.sha256(source.read("web/" + path)).hexdigest() == expected_digest

print(json.dumps({"status": "verified-existing-evidence", "payloads": len(manifest["files"]), "historicalFailed": 62, "qualifiedLocal": 78, "browserExecutionsByVerifier": 0}))
