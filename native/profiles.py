"""Local owner CLI only. Provision a new managed profile, never reuse or delete one."""

import argparse
import asyncio
import re
import sys

from runtime import execute

# Only this fixed command can use su. Starting the newly allocated profile
# and enabling an existing app continue as shell. No credentials are handled.
CREATE = "pm create-user --profileOf 0 --managed WutProfile"


def create_command(mode):
    if mode == "shell":
        return CREATE
    if mode not in ("aosp", "su"):
        raise ValueError("Unknown profile provisioning method")
    prefix = "/system/xbin/su 0 sh -c" if mode == "aosp" else "su -c"
    return prefix + """ 'test "$(id -u)" = 0 && """ + CREATE + "'"


async def prepare(serial, package, mode="shell"):
    if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+", package):
        raise ValueError("Invalid package")
    if package == "dev.wut.browser":
        raise ValueError("Choose a separate application")

    async def shell(*args):
        return (await execute("adb", "-s", serial, "shell", *args, timeout=90)).decode().strip()

    if (await shell("id", "-u") != "2000"
            or await shell("am", "get-current-user") != "0"):
        raise ValueError("Requires the authorized owner account and non-root ADB")
    if mode == "aosp" and await shell("getprop", "ro.build.type") not in ("userdebug", "eng"):
        raise ValueError("AOSP su requires an authorized debug build")
    packages = await shell("pm", "list", "packages", "-3", "--user", "0")
    if "package:" + package not in packages.splitlines():
        raise ValueError("Expected an installed user application in owner profile")

    async def inventory():
        users = await shell("pm", "list", "users")
        result = {int(n) for n in re.findall(r"UserInfo\{(\d+):", users)}
        if 0 not in result:
            raise ValueError("Unable to verify Android users")
        return result

    previous = await inventory()
    reply = await shell(create_command(mode))
    match = re.fullmatch(r"Success:.*\s([0-9]+)", reply)
    if not match:
        raise RuntimeError("Creation unconfirmed. Inspect Android profiles before retrying")
    user = int(match[1])
    if not 0 < user < 21474 or user in previous or user not in await inventory():
        raise RuntimeError("Could not verify a new profile. No app was installed")
    print(f"New Android profile {user}. Kept even if setup fails.", file=sys.stderr)
    await shell("am", "start-user", "-w", str(user))
    await shell("cmd", "package", "install-existing", "--user", str(user), package)
    packages = await shell("pm", "list", "packages", "-3", "--user", str(user))
    if "package:" + package not in packages.splitlines():
        raise RuntimeError(f"Application unavailable for profile {user}")
    return user


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--package", required=True)
    parser.add_argument("--mode", choices=["shell", "su", "aosp"], default="shell")
    parser.add_argument("--create-managed-profile", action="store_true", required=True,
                        help="Create one persistent Android profile for user 0")
    args = parser.parse_args()
    print(asyncio.run(prepare(args.serial, args.package, args.mode)))
