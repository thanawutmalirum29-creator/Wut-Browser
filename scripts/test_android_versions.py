import unittest

from android_versions import BASELINE_CODE, BASELINE_VERSION, CODE, VERSION, next_stable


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
        self.assertEqual(VERSION, next_stable(BASELINE_VERSION))
        self.assertEqual(CODE, BASELINE_CODE + 1)


if __name__ == "__main__":
    unittest.main()
