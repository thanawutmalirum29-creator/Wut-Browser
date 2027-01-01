import unittest
import json
from pathlib import Path

from android_versions import ANDROID_WEB_ONLY, BASELINE_CODE, BASELINE_VERSION, CLOUD_SOURCE_VERSION, CODE, VERSION, next_stable


class StableVersionsTest(unittest.TestCase):
    def test_increment_and_carry(self):
        for previous, expected in (("0.0.8", "0.0.9"), ("0.0.9", "0.1.0"),
                                   ("0.4.9", "0.5.0"), ("0.9.9", "1.0.0"),
                                   ("9.9.9", "10.0.0"), ("10.0.0", "10.0.1")):
            with self.subTest(previous=previous):
                self.assertEqual(next_stable(previous), expected)

    def test_no_extra_digits_or_suffixes(self):
        for invalid in ("0.4.10", "0.10.0", "01.0.0", "0.5", "0.5.0-beta"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                next_stable(invalid)

    def test_current_release_pair(self):
        if ANDROID_WEB_ONLY:
            self.assertEqual((VERSION, CODE, BASELINE_VERSION, BASELINE_CODE), ("0.7.2", 48, "0.7.1", 47))
        else:
            self.assertEqual(VERSION, next_stable(BASELINE_VERSION))
            self.assertEqual(CODE, BASELINE_CODE + 1)

    def test_cloud_host_image_uses_current_release_pair(self):
        root = Path(__file__).resolve().parents[1]
        self.assertEqual(json.loads((root / "cloud/package.json").read_text())["version"], CLOUD_SOURCE_VERSION)
        self.assertIn(f"    image: wut-cloud-host:{CLOUD_SOURCE_VERSION}",
                      (root / "cloud/compose.host.yaml").read_text().splitlines())
        workflow = (root / ".github/workflows/ci.yml").read_text()
        host = workflow.split("\n  cloud-host:\n", 1)[1].split("\n  cloud-play:\n", 1)[0]
        self.assertEqual(host.count("from android_versions import VERSION; print(VERSION)"), 2)
        self.assertIn('docker build -f cloud/Dockerfile --target host -t "$image" .', host)
        self.assertIn('docker save "$image" | gzip -1 > "evidence/image/$archive"', host)
        self.assertIn('archive="wut-cloud-host-$version.docker.tar.gz"', host)
        self.assertNotRegex(host, r"wut-cloud-host[:\-]\d+\.\d+\.\d+")
        self.assertIn('evidence/host/image.txt', host)
        self.assertIn('[publish-stable-v0.7.0] Package owner-approved WutBrowser release', workflow)
        self.assertIn('afcc8207349ec879164054e5b60f4bda883c68d3', workflow)
        self.assertNotIn('[publish-stable-v0.7.1] Package owner-approved WutBrowser release', workflow)


if __name__ == "__main__":
    unittest.main()
