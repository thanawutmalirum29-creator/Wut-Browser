"""Recompute the measured multi-stream gate from the receiver's raw JSON."""
import hashlib
import json
import math
from datetime import datetime
from pathlib import Path

SMOKE = (1, 2, 4, 6, 8)
DURATIONS = (30, 60, 120)


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def workloads(endurance):
    return [(n, 0) for n in SMOKE] + ([(8, minutes) for minutes in DURATIONS] if endurance else [])


def hashes(root):
    files = [root / path for path in ("cloud/test/multiscreen.mjs", "cloud/package-lock.json",
                                      "web/public/runtime/orbit-worker.js", "web/public/runtime/orbit-core.wasm")]
    for directory in ("cloud", "app/src/main/assets/cloud"):
        files.extend(p for p in (root / directory).iterdir() if p.suffix in {".js", ".mjs", ".css", ".html"})
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}


def validate_report(report, streams, minutes, source_sha, expected_hashes):
    label = f"{streams} streams, {minutes} minutes"
    require(report.get("source") == source_sha and report.get("sha256") == expected_hashes,
            f"Cloud Play source or input digest mismatch for {label}")
    require(report.get("status") == "passed" and report.get("phase") == "complete"
            and report.get("streams") == streams and report.get("minutes") == minutes,
            f"Incomplete Cloud Play run for {label}")
    identities = report["identities"]
    ids = [identity["sessionId"] for identity in identities]
    require(len(ids) == len(set(ids)) == streams and all(ids)
            and len({item["serverId"] for item in identities}) == (streams if streams <= 2 else streams // 2),
            f"Wrong game or host inventory for {label}")
    recovery = report["recovery"]
    survivors = report["survivors"]
    require(recovery["frames"] >= 2
            and recovery == dict(identities[0], interrupted=1, launches=streams, frames=recovery["frames"])
            and len(survivors) == streams - 1 and all(s["frames"] > 0 for s in survivors)
            and {s["sessionId"] for s in survivors} == set(ids) - {report["stopped"]}
            and report["stopped"] in ids and len(report["inputs"]) == streams
            and all(set(commands) >= {"tap", "key", "down", "move", "up"} and commands.count("key") == 2
                    for commands in report["inputs"]), f"Missing input, resume or stop proof for {label}")
    points = report["checkpoints"]
    minimum = minutes * 60_000 or 5_000
    wall = (datetime.fromisoformat(report["finished"]) - datetime.fromisoformat(report["started"])).total_seconds()
    require(len(points) == (2 * minutes + 1 if minutes else 2) and points[0]["elapsedMs"] == 0
            and wall * 1000 >= report["durationMs"] == points[-1]["elapsedMs"] >= minimum
            and len(report["totals"]) == streams, f"Insufficient duration or checkpoints for {label}")
    for step, point in enumerate(points):
        current = point["streams"]
        require(len(current) == streams and point["elapsedMs"] >= min(step * 30000, minimum),
                f"Missing sample for {label} at {step}")
        for index, item in enumerate(current):
            require(item["sessionId"] == ids[index] and item["serverId"] == identities[index]["serverId"]
                    and item["connection"] == "connected", f"Changed session at {label} checkpoint {step}")
            if step:
                previous = points[step - 1]["streams"][index]
                require(point["elapsedMs"] > points[step - 1]["elapsedMs"]
                        and all(item[k] > previous[k] for k in ("framesDecoded", "bytesReceived", "timestamp"))
                        and item["frameWidth"] > 0 and item["frameHeight"] > 0,
                        f"Stalled stream {index} at {label} checkpoint {step}")
    for index, total in enumerate(report["totals"]):
        first, last = points[0]["streams"][index], points[-1]["streams"][index]
        seconds = (last["timestamp"] - first["timestamp"]) / 1000
        frames = last["framesDecoded"] - first["framesDecoded"]
        size = last["bytesReceived"] - first["bytesReceived"]
        require(total["sessionId"] == ids[index] and seconds >= minimum / 1000
                and frames == total["frames"] and size == total["bytes"]
                and math.isclose(seconds, total["seconds"]) and math.isclose(frames / seconds, total["decodedFps"])
                and math.isclose(size * 8 / seconds / 1000, total["kbps"]),
                f"Inconsistent frame or byte counters for {label}")
    return {"streams": streams, "minutes": minutes, "durationMs": report["durationMs"],
            "browser": report["browser"], "totals": report["totals"]}


def validate_cloud(directory, source_sha, source_root, endurance):
    expected = {f"streams-{n}-{m}.json": (n, m) for n, m in workloads(endurance)}
    paths = list(Path(directory).rglob("streams-*.json"))
    require(len(paths) == len(expected) and {p.name for p in paths} == set(expected),
            "Missing, duplicate or unexpected multi-screen results")
    source_hashes = hashes(source_root)
    return [dict(validate_report(json.loads(p.read_bytes()), *expected[p.name], source_sha, source_hashes),
                 reportSha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in sorted(paths)]


def stage_image(evidence, main, output):
    """Bind the exported tar to the restarted image. Never load or start it with signing permissions."""
    import tempfile
    import shutil
    import re
    from merge_evidence import digest, git

    name = "wut-cloud-host-0.1.9.docker.tar.gz"
    require(evidence.run["head_sha"] == main and evidence.run["head_branch"] == "main" and
            evidence.run["event"] in ("push", "workflow_dispatch"), "Only a main image may be published")
    # Validate the export and restart from the same latest Host job.
    evidence = evidence.for_job("cloud-host")
    evidence.require_steps("cloud-host", ["Build and restart the container host", "Export the tested Docker image"])
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        evidence.download("cloud-image", root)
        image = (root / "image.txt").read_text().strip()
        require((root / "source.txt").read_text().splitlines() == [main, git("rev-parse", "HEAD^{tree}"), "v24.24.0"]
                and re.fullmatch("sha256:[0-9a-f]{64}", image)
                and "Wut container smoke passed " + image in (root / "container.log").read_text().splitlines(),
                "Container image is missing its health and restart proof")
        checksum = digest(root / name)
        require((root / "SHA256SUMS").read_text().strip() == f"{checksum}  {name}", "Wrong Docker archive digest")
        require(not (output / name).exists(), "Duplicate Docker image")
        shutil.copyfile(root / name, output / name)
        require(digest(output / name) == checksum, "Docker image changed during staging")
        return {"image": image, "file": name, "sha256": checksum,
                "artifact": evidence.downloaded[f"cloud-image-{evidence.attempt}"]}
