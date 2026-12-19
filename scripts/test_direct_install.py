"""Non-privileged policy checks. Never enable swap or touch a real server here."""
from pathlib import Path
import posixpath
import re
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Installer(unittest.TestCase):
    def test_swap_guard(self):
        cases = [
            (949, 0, 8192, "ext4", "add"), (2048, 0, 6144, "xfs", "add"),
            (1024, 2048, 8192, "ext4", "keep"), (4096, 0, 8192, "ext4", "keep"),
            (1024, 0, 6143, "ext4", "low-disk"), (1024, 0, 8900, "btrfs", "unsupported"),
        ]
        for ram, swap, disk, fs, expected in cases:
            result = subprocess.check_output(["bash", "-c",
                'source cloud/deploy/prepare-direct.sh; wut_swap_plan "$@"', "wut",
                str(ram), str(swap), str(disk), fs], cwd=ROOT, text=True)
            self.assertEqual(result.strip(), expected)

    def test_shell_and_immutable_runtime(self):
        for path in ["bootstrap.sh", "install-direct.sh", "deploy/wut", "deploy/prepare-direct.sh"]:
            subprocess.run(["bash", "-n", ROOT / "cloud" / path], check=True)
        overlay = (ROOT / "cloud/compose.prebuilt.yaml").read_text()
        mounts = re.findall(r"^      - (.*?):(/opt/wut/desktop/.*?):ro$", overlay, re.M)
        self.assertGreaterEqual(len(mounts), 9)
        self.assertEqual(len(mounts), len({dest for _, dest in mounts}))
        for source, dest in mounts:
            self.assertTrue((ROOT / "cloud" / source).is_file())
            self.assertNotIn("node_modules", dest)
        prepare = (ROOT / "cloud/deploy/prepare-direct.sh").read_text()
        self.assertIn(re.search(r"caddy:[^\s]+", overlay).group(), prepare)
        self.assertIn("sha256sum --check --status", prepare)
        self.assertIn("--no-build --pull never", (ROOT / "cloud/install-direct.sh").read_text())
        self.assertNotIn("down --volumes", (ROOT / "cloud/deploy/wut").read_text())

    def test_prebuilt_host_import_closure(self):
        overlay = (ROOT / "cloud/compose.prebuilt.yaml").read_text()
        self.assertIn("image: wut-direct-runtime:80297ec79df3\n", overlay)
        # Host modules copied into the pinned v0.2.0 image from fb8f8933.
        # A new sibling imported by an overlay must also be mounted; a file
        # existing in this checkout does not put it inside that old image.
        prefix = "/opt/wut/desktop/host/"
        baseline = {prefix + name for name in (
            "browser.mjs", "egress.mjs", "index.mjs", "peer.mjs", "sender.mjs",
            "sessions.mjs", "state.mjs", "vendor/control.mjs", "vendor/runtime.mjs",
            "vendor/protocol.mjs",
        )}
        mounts = dict((dest, ROOT / "cloud" / source) for source, dest in
                      re.findall(r"^      - (.*?):(/opt/wut/desktop/.*?):ro$", overlay, re.M))
        self.assertIn(prefix + "browser.mjs", mounts)
        self.assertEqual(mounts[prefix + "vendor/ad-domains.txt"].resolve(),
                         ROOT / "app/src/main/assets/ad-domains.txt")
        available = baseline | mounts.keys()
        for dest, source in mounts.items():
            if source.suffix != ".mjs":
                continue
            imports = re.findall(
                r"""(?:from\s+|import\s*(?:\(\s*)?|new URL\(\s*)['"](\.\.?/[^'"?#\s]+)""",
                source.read_text())
            for ref in imports:
                target = posixpath.normpath(posixpath.join(posixpath.dirname(dest), ref))
                if target.startswith(prefix):
                    self.assertIn(target, available, f"{dest} imports an unmounted Host module: {ref}")
