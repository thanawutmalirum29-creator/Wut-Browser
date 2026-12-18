"""Optional local owner service. No socket, IPC commands or receiver-supplied paths."""

import argparse
import json
import os
import subprocess

from performance import root_path

# su sees only this constant read-only program. Nothing from ADB output is
# interpolated into a new command. Android's thermal and memory policies stay on.
SAMPLE = """while true; do
  read orig compressed used rest < /sys/block/zram0/mm_stat
  read gpu rest < /sys/class/kgsl/kgsl-3d0/gpu_busy_percentage
  echo "${used:--} ${gpu:--}"
  sleep 20
done"""


def run(serial):
    os.umask(0o077)
    path = root_path(serial)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with subprocess.Popen(
            ["adb", "-s", serial, "shell", "-T", "su -c '" + SAMPLE + "'"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            text=True,
        ) as proc:
            for line in proc.stdout:
                values = line.split()
                if len(values) != 2:
                    continue
                data = {}
                if values[0].isdecimal():
                    data["zramBytes"] = int(values[0])
                if values[1].isdecimal() and int(values[1]) <= 100:
                    data["gpu"] = int(values[1])
                tmp = path.with_suffix(".tmp")
                tmp.write_text(json.dumps(data))
                tmp.replace(path)
    finally:
        path.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("serial")
    run(parser.parse_args().serial)
