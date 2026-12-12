"""Verify and unpack the actual published Web 0.2.0 migration baseline.

Only this pinned public release archive is accepted. The helper never fetches
credentials, runs archived code, or overwrites an existing baseline directory.
"""

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import stat
import zipfile


ARCHIVE_BYTES = 151986
ARCHIVE_SHA256 = "79457148b6c543ffdc182a4519be392e774f48d6d8a39aba41cad060f323bb75"
RELEASE_SOURCE = "77bdf15b382770bb06b3157335887b9f81a60c4c"
SHELL_BUILD = "b8d8d5df3e8be268ac7de208"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--receipt", required=True, type=Path)
    args = parser.parse_args()
    if args.archive.is_symlink() or not args.archive.is_file():
        raise ValueError("The baseline must be a regular archive file")
    if args.archive.stat().st_size != ARCHIVE_BYTES:
        raise ValueError("Published baseline archive size differs")
    data = args.archive.read_bytes()
    if hashlib.sha256(data).hexdigest() != ARCHIVE_SHA256:
        raise ValueError("Published baseline archive SHA-256 differs")
    if args.output.exists() or args.output.is_symlink() or args.receipt.exists() or args.receipt.is_symlink():
        raise ValueError("Use fresh baseline and receipt paths; preserve earlier attempts")
    payload = []
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) != 38 or sum(item.file_size for item in entries) > 1024 * 1024:
            raise ValueError("Unexpected published baseline inventory or expanded size")
        names = set()
        for item in entries:
            path = PurePosixPath(item.filename)
            mode = stat.S_IFMT(item.external_attr >> 16)
            if (item.filename in names or path.is_absolute() or ".." in path.parts
                    or "\\" in item.filename or str(path) != item.filename
                    or item.is_dir() or mode not in (0, stat.S_IFREG)
                    or item.flag_bits & 1):
                raise ValueError("Unsafe or duplicate baseline path: " + item.filename)
            names.add(item.filename)
            content = archive.read(item)  # Reading verifies the original ZIP CRC.
            if len(content) != item.file_size:
                raise ValueError("Truncated baseline entry: " + item.filename)
            payload.append((item.filename, content))
    shell = json.loads(dict(payload)["shell-manifest.json"])
    if shell["schema"] != 1 or shell["base"] != "/" or shell["build"] != SHELL_BUILD:
        raise ValueError("The archive is not the reviewed released shell")
    args.output.mkdir(parents=True, exist_ok=False)
    files = []
    for name, content in payload:
        destination = args.output.joinpath(*PurePosixPath(name).parts)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open("xb") as handle:
            handle.write(content)
        files.append({"path": name, "bytes": len(content),
                      "sha256": hashlib.sha256(content).hexdigest()})
    receipt = {"schema": 1, "status": "verified", "release": "web-v0.2.0",
               "source": RELEASE_SOURCE, "archiveBytes": len(data),
               "archiveSha256": ARCHIVE_SHA256, "shellBuild": SHELL_BUILD,
               "fileCount": len(files), "files": sorted(files, key=lambda item: item["path"])}
    args.receipt.parent.mkdir(parents=True, exist_ok=True)
    with args.receipt.open("x", encoding="utf-8") as handle:
        handle.write(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"status": receipt["status"], "release": receipt["release"],
                      "shellBuild": SHELL_BUILD, "files": len(files),
                      "archiveSha256": ARCHIVE_SHA256}))


if __name__ == "__main__":
    main()
