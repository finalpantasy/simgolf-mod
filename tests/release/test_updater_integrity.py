"""Actual-source Win32 updater checks using synthetic payloads and copy faults."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import unittest
import uuid

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("compiler")
parser.add_argument("--source", type=Path, default=ROOT / "port/src/updater/sgupdate.c")
parser.add_argument("--label", default="candidate")
args, remaining = parser.parse_known_args()
if not args.label.replace("-", "").isalnum():
    parser.error("label must be alphanumeric or hyphenated")
OUT = ROOT / "build/updater-integrity" / args.label
subprocess.run(["git", "check-ignore", "-q", "--", str(OUT)], cwd=ROOT, check=True)
OUT.mkdir(parents=True, exist_ok=True)

HARNESS = r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int fault;
static int stage_remove_fault_used;
static BOOL WINAPI copy_with_integrity_fault(LPCSTR from, LPCSTR to, BOOL fail_if_exists) {
  const char *name = strrchr(to, '\\'); name = name ? name + 1 : to;
  int golf = !strcmp(name, "golf.exe"), alias = !strcmp(name, "Sim Golf Remastered.exe");
  if (fault == 4 && golf) {
    FILE *f = fopen(from, "wb"); if (!f) return FALSE; fclose(f);
  }
  BOOL copied = CopyFileA(from, to, fail_if_exists);
  if (copied && ((fault == 1 && golf) || (fault == 3 && alias))) {
    FILE *f = fopen(to, "wb"); if (!f) return FALSE; fclose(f);
  } else if (copied && fault == 2 && golf) {
    FILE *f = fopen(to, "r+b"); if (!f) return FALSE;
    int first = fgetc(f); rewind(f); fputc(first ^ 1, f); fclose(f);
  }
  return copied;
}
static HANDLE WINAPI find_first_with_integrity_fault(LPCSTR pattern, LPWIN32_FIND_DATAA data) {
  if (fault == 5 && !stage_remove_fault_used && strstr(pattern, "stage-stale\\*")) {
    stage_remove_fault_used = 1;
    fprintf(stderr, "TEST_INJECTED: stale stage enumeration failure\n");
    SetLastError(ERROR_ACCESS_DENIED);
    return INVALID_HANDLE_VALUE;
  }
  return FindFirstFileA(pattern, data);
}
#define CopyFileA copy_with_integrity_fault
#define FindFirstFileA find_first_with_integrity_fault
#define main updater_command_entry
#include "SOURCE"
#undef main
#undef FindFirstFileA
#undef CopyFileA
int main(int argc, char **argv) {
  const char *mode = getenv("SIMGOLF_TEST_COPY_FAULT"); fault = mode ? atoi(mode) : 0;
  return updater_command_entry(argc, argv);
}
'''

class Integrity(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exe = OUT / "integrity.exe"
        source = OUT / "integrity.c"
        source.write_text(HARNESS.replace("SOURCE", args.source.resolve().as_posix()))
        result = subprocess.run([args.compiler, "--target=i686-pc-windows-msvc", "/nologo", "/O2",
            "/D_CRT_SECURE_NO_WARNINGS", "/Fe:" + str(cls.exe), "/Fo:" + str(OUT / "integrity.obj"), str(source),
            "/link", "/SUBSYSTEM:WINDOWS", "/ENTRY:mainCRTStartup", "/MANIFEST:EMBED",
            "/MANIFESTUAC:level='asInvoker' uiAccess='false'"], cwd=OUT, capture_output=True, text=True)
        if result.returncode:
            raise RuntimeError(result.stdout + result.stderr)

    def setUp(self):
        self.case = OUT / ("case-" + uuid.uuid4().hex[:8])
        self.app = self.case / "app"
        self.stage = self.app / "updates/stage-fixture/app"
        self.stage.mkdir(parents=True)
        self.old = {"golf.exe": b"old-golf-sentinel", "Sim Golf Remastered.exe": b"old-alias-sentinel",
                    "mods.ini": b"protected-player-settings"}
        for name, data in self.old.items(): (self.app / name).write_bytes(data)
        self.payload = b"new synthetic program payload"
        (self.stage / "golf.exe").write_bytes(self.payload)

    def run_apply(self, fault=0):
        env = dict(os.environ, SIMGOLF_TEST_COPY_FAULT=str(fault))
        result = subprocess.run([str(self.exe), "--apply", "--app", str(self.app), "--stage", str(self.stage)],
                                env=env, capture_output=True, text=True)
        (self.case / "apply-result.json").write_text(json.dumps({"exit": result.returncode, "log": result.stderr}, indent=2))
        return result

    def assert_original_intact(self):
        for name, data in self.old.items(): self.assertEqual((self.app / name).read_bytes(), data, name)

    def test_empty_staged_program_is_refused_before_backup(self):
        (self.stage / "golf.exe").write_bytes(b"")
        result = self.run_apply()
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assert_original_intact()
        self.assertFalse(list((self.app / "updates").glob("backup-*")))

    def test_empty_program_in_checksum_valid_archive_is_refused(self):
        release = self.case / "release/SimGolf-Test/app"
        release.mkdir(parents=True)
        (release / "golf.exe").write_bytes(b"")
        archive = self.case / "release.zip"
        tar = str(Path(os.environ.get("SystemRoot", "C:/Windows")) / "System32/tar.exe")
        subprocess.run([tar, "-a", "-cf", str(archive), "-C", str(release.parents[1]), "SimGolf-Test"], check=True)
        checksum = self.case / "release.sha256"
        checksum.write_text(hashlib.sha256(archive.read_bytes()).hexdigest() + "  release.zip\n")
        destination = self.app / "updates/stage-empty-archive"
        result = subprocess.run([str(self.exe), "--prepare", "--zip", str(archive), "--sha", str(checksum),
                                 "--stage", str(destination)], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assert_original_intact()
        self.assertFalse(destination.exists())

    def test_failed_stage_cleanup_does_not_reuse_stale_program(self):
        destination = self.app / "updates/stage-stale"
        old_program = b"old-staged-program-sentinel"
        (destination / "app").mkdir(parents=True)
        (destination / "app/golf.exe").write_bytes(old_program)
        release = self.case / "release-stale/SimGolf-Test/app"
        release.mkdir(parents=True)
        (release / "release-info.txt").write_text("valid archive without golf.exe")
        archive = self.case / "release-stale.zip"
        tar = str(Path(os.environ.get("SystemRoot", "C:/Windows")) / "System32/tar.exe")
        subprocess.run([tar, "-a", "-cf", str(archive), "-C", str(release.parents[1]), "SimGolf-Test"], check=True)
        checksum = self.case / "release-stale.sha256"
        checksum.write_text(hashlib.sha256(archive.read_bytes()).hexdigest() + "  release-stale.zip\n")
        result = subprocess.run([str(self.exe), "--prepare", "--zip", str(archive), "--sha", str(checksum),
                                 "--stage", str(destination)], env=dict(os.environ, SIMGOLF_TEST_COPY_FAULT="5"),
                                capture_output=True, text=True)
        self.assertIn("TEST_INJECTED: stale stage enumeration failure", result.stderr)
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assertEqual((destination / "app/golf.exe").read_bytes(), old_program)
        self.assertFalse((destination / "app/release-info.txt").exists())

    def test_success_updates_both_launchers_with_identical_payload(self):
        result = self.run_apply()
        self.assertEqual(result.returncode, 0, result.stderr)
        for name in ("golf.exe", "Sim Golf Remastered.exe"):
            self.assertEqual((self.app / name).read_bytes(), self.payload)
        self.assertEqual((self.app / "mods.ini").read_bytes(), self.old["mods.ini"])

    def test_zero_byte_copy_reported_as_success_rolls_back(self):
        result = self.run_apply(1)
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assert_original_intact()

    def test_equal_size_corrupt_copy_rolls_back(self):
        result = self.run_apply(2)
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assert_original_intact()

    def test_zero_byte_named_launcher_rolls_back(self):
        result = self.run_apply(3)
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assert_original_intact()

    def test_source_truncated_after_preflight_rolls_back(self):
        result = self.run_apply(4)
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assert_original_intact()

if __name__ == "__main__": unittest.main(argv=[__file__, *remaining])
