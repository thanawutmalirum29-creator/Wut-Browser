import gzip
import random
import struct
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import apk_delta as delta


class AndroidDeltaTest(unittest.TestCase):
    def test_all_archive_pins_belong_to_the_published_baseline(self):
        expected = {f"wut-browser-{delta.BASELINE_VERSION}-{abi}.apk.zip" for abi in delta.ABIS}
        self.assertEqual(set(delta.BASELINE_ZIPS), expected)
        hashes = {delta.BASELINE_SHA256, *delta.BASELINE_ZIPS.values()}
        self.assertEqual(len(hashes), len(delta.VARIANTS))
        for digest in hashes:
            self.assertRegex(digest, r"^[0-9a-f]{64}$")

    def test_multi_engine_budget_only_applies_to_universal(self):
        from unittest.mock import patch
        a, b = b"old", b"larger-combined-package"
        with patch.object(delta, "MAX_BYTES", 8), patch.object(delta, "MAX_UNIVERSAL_BYTES", 24):
            with self.assertRaises(ValueError):
                delta.encode(a, b)
            data = delta.encode(a, b, universal=True)
            with self.assertRaises(ValueError):
                delta.reconstruct(a, data, len(b))
            self.assertEqual(delta.reconstruct(a, data, len(b), universal=True), b)
            with self.assertRaises(ValueError):
                delta.encode(a, b + b"oversized", universal=True)

    def test_reuses_shifted_blocks_and_reconstructs_exact_signed_bytes(self):
        data = random.Random(37).randbytes(500000)
        new = b"prefix" + data[250000:] + b"changed" + data[:250000] + b"signature"
        patch = delta.encode(data, new)
        self.assertLess(len(patch), len(new) // 10)
        self.assertEqual(delta.reconstruct(data, patch, len(new)), new)
        self.assertEqual(patch, delta.encode(data, new))

    def test_wire_format_matches_android_reader(self):
        a, b = b"A"*512 + b"\xa7\x80", b"B"*512 + b"\xa7\x81"
        raw = gzip.decompress(delta.encode(a + b, b + b"XYZ"))
        self.assertEqual(raw, b"WUTD0001" + struct.pack(">iii", 514, 514, -3) + b"XYZ")

    def test_invalid_lengths_offsets_truncation_and_trailing_data_rejected(self):
        for malformed in (b"", struct.pack(">i", 0), struct.pack(">ii", 1, -1), struct.pack(">ii", 1, 3),
                          struct.pack(">i", -5000), struct.pack(">i", -1), struct.pack(">i", -1)+b"xy"):
            with self.subTest(malformed=malformed), self.assertRaises((ValueError, struct.error)):
                delta.reconstruct(b"abc", gzip.compress(delta.MAGIC + malformed), 1)

    def test_unexpected_baseline_is_never_a_patch_input(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            for abi in delta.VARIANTS:
                suffix = ".apk" if abi == "universal" else f"-{abi}.apk.zip"
                (root / ("wut-browser-" + delta.BASELINE_VERSION + suffix)).write_bytes(b"other")
                with self.assertRaises(ValueError):
                    delta.baseline(root, abi)
