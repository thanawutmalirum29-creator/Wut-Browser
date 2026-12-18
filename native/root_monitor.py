"""Optional owner-only statistics. Root never runs the Android bridge."""

import argparse
import json
import os
import subprocess

from performance import root_path, root_sample

# Both su variants run the same fixed, read-only program. No serial, package,
# process name or receiver data is interpolated into the remote command.
SAMPLE = """[ "$(id -u)" = 0 ] || exit 1
used=-
gpu=-
if [ -r /sys/block/zram0/mm_stat ]; then
  read orig compressed used rest < /sys/block/zram0/mm_stat
fi
if [ -r /sys/class/kgsl/kgsl-3d0/gpu_busy_percentage ]; then
  read gpu rest < /sys/class/kgsl/kgsl-3d0/gpu_busy_percentage
fi
echo "wut-v1 ${used:--} ${gpu:--}"
"""


def command(serial, aosp, once):
    # AOSP userdebug su takes a numeric UID, unlike interactive su managers.
    prefix = "/system/xbin/su 0 sh -c" if aosp else "su -c"
    script = SAMPLE if once else "while true; do\n" + SAMPLE + "sleep 20\ndone"
    return ["adb", "-s", serial, "shell", "-T", prefix + " '" + script + "'"]


def sample(serial, aosp=False):
    output = subprocess.check_output(
        command(serial, aosp, True),
        text=True,
        timeout=30,
        stdin=subprocess.DEVNULL,
    )
    return parse(output)


def parse(output):
    fields = output.split()
    if len(fields) != 3 or fields[0] != "wut-v1":
        raise RuntimeError("Unexpected root monitor reply")
    return root_sample(
        {
            name: int(value)
            for name, value in zip(("zramBytes", "gpu"), fields[1:])
            if value.isdecimal()
        }
    )


def run(serial, aosp=False, once=False):
    os.umask(0o077)
    if aosp:
        build = subprocess.check_output(
            ["adb", "-s", serial, "shell", "getprop", "ro.build.type"],
            text=True,
            timeout=10,
        )
        if build.strip() not in ("userdebug", "eng"):
            raise RuntimeError("AOSP mode requires an authorized debug build")
    if once:
        print(json.dumps(sample(serial, aosp)))
        return
    path = root_path(serial)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    try:
        # Keep one authorization for the session, not a new su prompt on every tick.
        with subprocess.Popen(
            command(serial, aosp, False),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            text=True,
        ) as proc:
            try:
                for line in proc.stdout:
                    tmp.write_text(json.dumps(parse(line)))
                    tmp.replace(path)
                if proc.wait():
                    raise RuntimeError("Root monitor stopped")
            finally:
                if proc.poll() is None:
                    proc.terminate()
    finally:
        tmp.unlink(missing_ok=True)
        path.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("serial")
    parser.add_argument("--aosp", action="store_true", help="Use userdebug/eng su")
    parser.add_argument(
        "--once", action="store_true", help="Print one read without publishing it"
    )
    args = parser.parse_args()
    try:
        run(args.serial, args.aosp, args.once)
    except KeyboardInterrupt:
        pass
