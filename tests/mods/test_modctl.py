"""tools/modctl end to end on copies of the fixtures (task-11).

  python -m unittest tests/mods/test_modctl.py     (from the repo root)

Needs build/native/modctl_core.exe. tools/check.sh runs it.
"""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MODCTL = os.path.join(ROOT, "tools", "modctl", "modctl.py")
FIX = os.path.join(ROOT, "tests", "mods", "sets")


def run(mods_dir, *args):
    p = subprocess.run([sys.executable, MODCTL, "--mods-dir", mods_dir, *args], capture_output=True, text=True)
    return p.returncode, p.stdout.replace("\r", ""), p.stderr


class ModctlTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="modctl-")
        self.samples = os.path.join(self.tmp, "samples")
        shutil.copytree(os.path.join(FIX, "samples"), self.samples)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_list_and_check(self):
        rc, out, _ = run(self.samples, "list")
        self.assertEqual(rc, 0)
        self.assertIn("#1  pricier_greens 1.0.0", out)
        self.assertIn("#2  members_discount 1.0.0", out)
        rc, out, _ = run(self.samples, "check")
        self.assertEqual(rc, 0, out)
        self.assertIn("members_discount wins (it loads later), value 0.8", out)
        rc, out, _ = run(os.path.join(FIX, "complex"), "check")
        self.assertEqual(rc, 1, "errors in the complex fixture fail the check")
        self.assertIn("error cycle: load order cycle: ring_a -> ring_b -> ring_a", out)

    def test_conflicts_and_order(self):
        rc, out, _ = run(self.samples, "conflicts")
        self.assertIn("CONFLICT: setting economy.green_fee_scale", out)
        self.assertIn("-> members_discount wins (later in load order), value 0.8", out)
        self.assertIn("merged: setting economy.income_scale", out)
        self.assertIn("-> all apply, value 1.32", out)
        rc, out, _ = run(self.samples, "order", "pricier_greens", "--after", "members_discount")
        self.assertEqual(rc, 0, out)
        self.assertIn("1. members_discount", out)
        self.assertIn("2. pricier_greens", out)
        rc, out, _ = run(self.samples, "conflicts")
        self.assertIn("-> pricier_greens wins (later in load order), value 1.5", out)

    def test_enable_disable(self):
        rc, out, _ = run(self.samples, "disable", "members_discount")
        self.assertEqual(rc, 0, out)
        rc, out, _ = run(self.samples, "order")
        self.assertIn("1. pricier_greens", out)
        self.assertNotIn("members_discount", out)
        run(self.samples, "enable", "members_discount")
        rc, out, _ = run(self.samples, "--json", "order")
        self.assertEqual(out.strip(), '["pricier_greens", "members_discount"]')

    def test_profiles(self):
        rc, out, err = run(self.samples, "profile", "create", "trial", "--from", "reversed")
        self.assertEqual(rc, 0, err)
        run(self.samples, "profile", "use", "trial")
        rc, out, _ = run(self.samples, "profile")
        self.assertIn("* trial: members_discount, pricier_greens", out)
        self.assertIn("  vanilla: (no mods: the original game)", out)
        run(self.samples, "profile", "delete", "trial")
        rc, out, _ = run(self.samples, "order")
        self.assertIn('profile "vanilla"', out, "deleting the active profile falls back to vanilla")
        rc, out, err = run(self.samples, "enable", "pricier_greens")
        self.assertEqual(rc, 2)
        self.assertIn('the active profile is "vanilla"', err)
        rc, out, err = run(self.samples, "profile", "create", "vanilla")
        self.assertEqual(rc, 2, "vanilla cannot be edited")

    def test_new_and_validate(self):
        rc, out, err = run(self.samples, "new", "my_mod", "--name", "My mod")
        self.assertEqual(rc, 0, err)
        rc, out, _ = run(self.samples, "validate", os.path.join(self.samples, "my_mod"))
        self.assertEqual(rc, 0, out)
        self.assertIn("ok: my_mod 0.1.0", out)
        rc, out, _ = run(self.samples, "enable", "my_mod")
        self.assertEqual(rc, 0, out)
        rc, out, _ = run(self.samples, "order")
        self.assertIn("3. my_mod 0.1.0", out)
        rc, out, _ = run(self.samples, "validate", os.path.join(FIX, "complex", "broken"))
        self.assertEqual(rc, 1)
        self.assertIn("op must be set, add, mul, min, max, append or remove", out)
        rc, out, err = run(self.samples, "new", "Bad Name")
        self.assertEqual(rc, 2)

    def test_first_edit_creates_load_order(self):
        empty = os.path.join(self.tmp, "fresh")
        shutil.copytree(os.path.join(FIX, "samples", "pricier_greens"), os.path.join(empty, "pricier_greens"))
        rc, out, _ = run(empty, "order")
        self.assertIn("(no mods: the original game)", out, "no load_order.toml: zero mods")
        rc, out, err = run(empty, "enable", "pricier_greens")
        self.assertEqual(rc, 0, err)
        rc, out, _ = run(empty, "order")
        self.assertIn('profile "default"', out)
        self.assertIn("1. pricier_greens", out)


if __name__ == "__main__":
    unittest.main()
