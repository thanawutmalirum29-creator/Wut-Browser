"""Recompute same-input API 37 timing observations from seven original GitHub ZIPs."""
import hashlib
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile


INPUTS = json.loads(Path(__file__).with_name("inputs.json").read_bytes())
EVENT = re.compile(r"TestRunner: (started|finished): (\w+)\(dev\.wut\.browser\.(\w+)\)")
STAMP = re.compile(r"12-14 (\d+):(\d+):(\d+)\.(\d+)\s+(\d+)\s+(\d+)")


def sha(value):
    return hashlib.sha256(value).hexdigest()


def observe(log, valid):
    """Follow TestRunner PID/TID and count only XML-confirmed pass windows."""
    rows = {}
    active = swipe = None
    for line in log.decode(errors="replace").splitlines():
        event = EVENT.search(line)
        if event is None and active is None:
            continue
        stamp = STAMP.match(line)
        if not stamp:
            continue
        hour, minute, second, ms, pid, tid = map(int, stamp.groups())
        time = ((hour * 60 + minute) * 60 + second) * 1000 + ms
        if event:
            phase, method, cls = event.groups()
            key = f"{cls}#{method}"
            if key not in valid:
                continue
            if phase == "started":
                assert active is None and key not in rows
                active = (key, pid, tid)
                start = time
                rows[key] = {"longFrameMessages": 0, "swipeToNextDumpMs": []}
            else:
                assert active == (key, pid, tid) and swipe is None and time >= start
                rows[key]["elapsedMs"] = time - start
                active = None
        elif pid == active[1]:
            if "HWUI" in line and "Davey! duration=" in line:
                rows[active[0]]["longFrameMessages"] += 1
            if tid == active[2] and active[0].startswith("LocalizationDeviceTest#") and "UiDevice:" in line:
                if swipe is not None:
                    assert "Dumping window hierarchy" in line and time > swipe
                    rows[active[0]]["swipeToNextDumpMs"].append(time - swipe)
                    swipe = None
                elif "Swiping from" in line and "in 100 steps." in line:
                    swipe = time
    assert set(rows) == valid and active is None
    return rows


def measure(directory, entry):
    archive = directory / f"{entry['id']}.zip"
    assert entry["digest"] == "sha256:" + sha(archive.read_bytes())
    assert entry["size_in_bytes"] == archive.stat().st_size
    with ZipFile(archive) as z:
        assert z.testzip() is None and len(z.namelist()) == len(set(z.namelist()))
        run = json.loads(z.read("evidence/device-run.json"))
        assert run["androidApi"] == 37
        apk = json.loads(z.read("evidence/preserved-candidate-inputs.json"))
        summary = json.loads(z.read("evidence/android-tests.json"))
        xml = ET.fromstring(z.read("evidence/android-tests.xml"))
        valid = {c.attrib["classname"].removeprefix("dev.wut.browser.") + "#" + c.attrib["name"]
                 for c in xml.findall("testcase") if not len(c)}
        assert len(valid) == summary["passed"]
        data = z.read("evidence/main-suite-logcat.txt")
        rows = observe(data, valid)
        boot = next(re.search(r"Boot completed in (\d+) ms", line).group(1)
                    for line in entry["jobLogExcerpt"] if "Boot completed in" in line)
        receipt = dict(artifact=entry["id"], lane=run["lane"], source=run["source"], status=run["status"],
                       exit=run["exitCode"], summary=summary, logSha256=sha(data), bootMs=int(boot),
                       apks=apk, image=run["systemImageMetadataSha256"],
                       emulator=sha(z.read("evidence/emulator-version.txt")),
                       provider=sha(z.read("evidence/webview-provider.txt")))
        return receipt, rows


def main(directory):
    sources, samples = zip(*(measure(directory, entry) for entry in INPUTS))
    for field in ("emulator", "provider", "image"):
        assert all(s[field] == sources[0][field] for s in sources)
    for field in ("apks", "source"):
        assert all(s[field] == sources[1][field] for s in sources[1:])
    assert sources[1]["exit"] == 124 and not sources[1]["summary"]["runnerCompleted"]
    assert all(s["exit"] == 0 and s["summary"]["runnerCompleted"] for s in sources if s != sources[1])
    previous, failed, *shards = samples
    shard = {key: dict(row, lane=src["lane"]) for src, cases in zip(sources[2:], shards)
             for key, row in cases.items()}
    assert len(shard) == sum(map(len, shards)) == 58
    assert len(failed) == 32 and failed.keys() <= previous.keys() & shard.keys()
    assert list(failed)[:6] == list(previous)[:6] == list(shards[0])[:6]
    observations = {"previousCanonical": previous, "failedCanonical": failed, "sameSourceIsolated": shard}
    totals = {}
    for name, rows in observations.items():
        selected = [rows[key] for key in failed]
        intervals = [ms for row in selected for ms in row["swipeToNextDumpMs"]]
        assert len(intervals) == 5
        totals[name] = dict(elapsedMs=sum(row["elapsedMs"] for row in selected),
                            firstSixMs=sum(row["elapsedMs"] for row in selected[:6]),
                            longFrameMessages=sum(row["longFrameMessages"] for row in selected),
                            firstSixLongFrameMessages=sum(row["longFrameMessages"] for row in selected[:6]),
                            swipeToNextDumpMs=sum(intervals))
    print(json.dumps(dict(inputs=sources, matchedTotals=totals,
                          methods={key: {name: rows[key] for name, rows in observations.items()}
                                   for key in failed}), indent=2))


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Run without Python optimization to check ZIP and source assertions")
    main(Path(sys.argv[1]))
