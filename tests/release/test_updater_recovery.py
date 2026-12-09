"""Exercise real updater rollback with deterministic Win32 restore failure.

Only synthetic files in ignored build/updater-recovery are used. No game or
network is needed; CreateProcess is intercepted so no updated payload executes.
"""
import argparse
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
OUT = ROOT / "build/updater-recovery" / args.label
subprocess.run(["git", "-C", str(ROOT), "check-ignore", "-q", "--", "build/updater-recovery"], check=True)
OUT.mkdir(parents=True, exist_ok=True)

HARNESS = r"""
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int fail_restore, fail_partial_copy, deny_partial_delete, fail_attributes, setup_attribute_queries, restarts;
static BOOL WINAPI move_with_restore_fault(LPCSTR from, LPCSTR to, DWORD flags) {
  if (fail_restore && strstr(from, "backup-") && strstr(to, "golf.exe")) {
    SetLastError(ERROR_ACCESS_DENIED);
    return FALSE;
  }
  return MoveFileExA(from, to, flags);
}
static VOID WINAPI frozen_time(LPSYSTEMTIME st) {
  SYSTEMTIME fixed = {2026, 1, 0, 5, 2, 3, 4, 0};
  *st = fixed;
}
static BOOL WINAPI capture_restart(LPCSTR app, LPSTR command, LPSECURITY_ATTRIBUTES pa,
  LPSECURITY_ATTRIBUTES ta, BOOL inherit, DWORD flags, LPVOID env, LPCSTR cwd,
  LPSTARTUPINFOA si, LPPROCESS_INFORMATION pi) {
  (void)app; (void)command; (void)pa; (void)ta; (void)inherit; (void)flags;
  (void)env; (void)cwd; (void)si; (void)pi;
  restarts++;
  SetLastError(ERROR_BAD_EXE_FORMAT);
  return FALSE;
}
static BOOL WINAPI partial_copy_fault(LPCSTR from, LPCSTR to, BOOL fail_if_exists) {
  if (fail_partial_copy && strstr(from, "sgsetup.exe") && strstr(to, "sgsetup.exe")) {
    HANDLE h = CreateFileA(to, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h != INVALID_HANDLE_VALUE) {
      const char partial[] = "partial new-only payload";
      DWORD written = 0;
      WriteFile(h, partial, sizeof partial - 1, &written, NULL);
      CloseHandle(h);
    }
    SetLastError(ERROR_DISK_FULL);
    return FALSE;
  }
  return CopyFileA(from, to, fail_if_exists);
}
static BOOL WINAPI deny_partial_delete_fault(LPCSTR path) {
  if (deny_partial_delete && strstr(path, "sgsetup.exe")) {
    SetLastError(ERROR_ACCESS_DENIED);
    return FALSE;
  }
  return DeleteFileA(path);
}
static DWORD WINAPI fail_get_file_attributes(LPCSTR path) {
  if (fail_attributes == 1 && strstr(path, "sgsetup.exe") && !strstr(path, "stage-fixture")) {
    // The first destination lookup establishes that this new-only item is absent.
    // Fail the second lookup, when rollback tries to inspect the partial copy.
    if (++setup_attribute_queries > 1) {
      SetLastError(ERROR_ACCESS_DENIED);
      return INVALID_FILE_ATTRIBUTES;
    }
  }
  if (fail_attributes == 2 && strstr(path, "backup-20200101-000000") && strstr(path, ".update-complete")) {
    SetLastError(ERROR_ACCESS_DENIED);
    return INVALID_FILE_ATTRIBUTES;
  }
  return GetFileAttributesA(path);
}
#define MoveFileExA move_with_restore_fault
#define GetFileAttributesA fail_get_file_attributes
#define GetLocalTime frozen_time
#define CreateProcessA capture_restart
#define CopyFileA partial_copy_fault
#define DeleteFileA deny_partial_delete_fault
#define main updater_command_entry
#include "SOURCE"
#undef main
#undef DeleteFileA
#undef CopyFileA
#undef CreateProcessA
#undef GetLocalTime
#undef GetFileAttributesA
#undef MoveFileExA
int main(int argc, char **argv) {
  if (argc != 8) return 3;
  fail_restore = atoi(argv[3]);
  fail_partial_copy = atoi(argv[5]);
  deny_partial_delete = atoi(argv[6]);
  fail_attributes = atoi(argv[7]);
  int rc = do_apply(argv[1], argv[2], 0, 1, atoi(argv[4]));
  printf("RESTART_ATTEMPTS=%d\n", restarts);
  return rc;
}
"""

class Recovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exe = OUT / "recovery.exe"
        source = OUT / "recovery.c"
        source.write_text(HARNESS.replace("SOURCE", args.source.resolve().as_posix()), encoding="utf-8")
        compiled = subprocess.run([args.compiler, "--target=i686-pc-windows-msvc", "/nologo", "/O2", "/D_CRT_SECURE_NO_WARNINGS",
            "/Fe:" + str(cls.exe), "/Fo:" + str(OUT / "recovery.obj"), str(source)],
            cwd=OUT, capture_output=True, text=True)
        if compiled.returncode:
            raise RuntimeError(compiled.stdout + compiled.stderr)

    def setUp(self):
        self.case = OUT / ("case-" + str(uuid.uuid4()))
        self.app = self.case / "app"
        self.stage = self.app / "updates/stage-fixture/app"
        self.stage.mkdir(parents=True)
        self.old = b"unique-original-program-recovery-sentinel"
        (self.app / "golf.exe").write_bytes(self.old)
        (self.app / "Sim Golf Remastered.exe").write_bytes(b"original-alias")
        (self.app / "SDL2.dll").write_bytes(b"original-dll")
        (self.app / "mods.ini").write_bytes(b"protected-player-mods")
        (self.stage / "golf.exe").write_bytes(b"new-program")
        (self.stage / "SDL2.dll").write_bytes(b"new-dll")

    def assert_case_owned(self, path):
        root = os.path.normcase(str(self.case.resolve(strict=True)))
        resolved = os.path.normcase(str(path.resolve(strict=True)))
        self.assertEqual(os.path.commonpath([root, resolved]), root,
                         f"test path escaped its owned fixture root: {resolved}")

    def run_apply(self, restore_fault=0, fail_after=0, partial_copy=0, deny_delete=0, fail_attributes=0):
        result = subprocess.run([str(self.exe), str(self.app), str(self.stage),
            str(restore_fault), str(fail_after), str(partial_copy), str(deny_delete), str(fail_attributes)],
            capture_output=True, text=True)
        (self.case / ("receipt-" + str(uuid.uuid4()) + ".json")).write_text(json.dumps({
            "returncode": result.returncode, "stdout": result.stdout, "stderr": result.stderr,
        }, indent=2), encoding="utf-8")
        self.assertEqual((self.app / "mods.ini").read_bytes(), b"protected-player-mods")
        return result

    def old_copies(self):
        return [p for p in (self.app / "updates").rglob("golf.exe") if p.read_bytes() == self.old]

    def test_failed_restore_preserves_original_copy(self):
        result = self.run_apply(1, 3)
        self.assertEqual(result.returncode, 1)
        self.assertIn("ROLLBACK of golf.exe failed", result.stderr)
        self.assertTrue(self.old_copies(), "failed rollback must retain the original payload for recovery")
        self.assertEqual((self.app / "updates/last_update.txt").read_text().strip(), "failed")

    def test_incomplete_rollback_never_restarts_partial_install(self):
        result = self.run_apply(1, 3)
        self.assertEqual(result.returncode, 1)
        self.assertIn("RESTART_ATTEMPTS=0", result.stdout)

    def test_failed_removal_of_partial_new_only_copy_is_incomplete_rollback(self):
        (self.stage / "sgsetup.exe").write_bytes(b"new-setup")
        self.assertFalse((self.app / "sgsetup.exe").exists())
        result = self.run_apply(partial_copy=1, deny_delete=1)
        self.assertEqual(result.returncode, 1)
        self.assertTrue((self.app / "sgsetup.exe").is_file())
        self.assertEqual((self.app / "sgsetup.exe").read_bytes(), b"partial new-only payload")
        self.assertIn("ROLLBACK removal of sgsetup.exe failed", result.stderr)
        self.assertIn("rollback incomplete", result.stderr)
        self.assertIn("RESTART_ATTEMPTS=0", result.stdout)
        self.assertEqual((self.app / "updates/last_update.txt").read_text().strip(), "failed")
        backups = list((self.app / "updates").glob("backup-*"))
        self.assertEqual(len(backups), 1, "incomplete rollback state must be retained")
        self.assertTrue(backups[0].is_dir())

    def test_attribute_failure_preserves_partial_new_only_copy_and_recovery_state(self):
        (self.stage / "sgsetup.exe").write_bytes(b"new-setup")
        result = self.run_apply(partial_copy=1, fail_attributes=1)
        self.assertEqual(result.returncode, 1)
        self.assertEqual((self.app / "sgsetup.exe").read_bytes(), b"partial new-only payload")
        self.assertIn("cannot inspect", result.stderr)
        self.assertIn("ROLLBACK removal of sgsetup.exe failed", result.stderr)
        self.assertIn("rollback incomplete", result.stderr)
        self.assertIn("RESTART_ATTEMPTS=0", result.stdout)
        self.assertEqual((self.app / "updates/last_update.txt").read_text().strip(), "failed")
        backups = list((self.app / "updates").glob("backup-*"))
        self.assertEqual(len(backups), 1, "incomplete rollback state must be retained")
        self.assertFalse((backups[0] / ".update-complete").exists())

    def test_complete_rollback_restores_and_can_restart(self):
        result = self.run_apply(0, 3)
        self.assertEqual(result.returncode, 1)
        self.assertEqual((self.app / "golf.exe").read_bytes(), self.old)
        self.assertEqual((self.app / "Sim Golf Remastered.exe").read_bytes(), b"original-alias")
        self.assertIn("RESTART_ATTEMPTS=1", result.stdout)

    def test_same_second_retry_cannot_delete_existing_recovery_folder(self):
        sentinels = []
        for name in ("backup-20260105-020304", "backup-20260105-020304-000"):
            previous = self.app / "updates" / name
            previous.mkdir()
            sentinel = previous / "golf.exe"
            sentinel.write_bytes(self.old)
            sentinels.append(sentinel)
        result = self.run_apply(0, 1)
        self.assertEqual(result.returncode, 1)
        self.assertIn("test failure at item 1", result.stderr)
        for sentinel in sentinels:
            self.assertTrue(sentinel.is_file(), "a backup from another attempt must never be reused or removed")
            self.assertEqual(sentinel.read_bytes(), self.old)

    def test_success_preserves_unmarked_recovery_backup(self):
        previous = self.app / "updates/backup-20200101-000000"
        previous.mkdir()
        sentinel = previous / "golf.exe"
        sentinel.write_bytes(self.old)
        result = self.run_apply()
        self.assertEqual(result.returncode, 0)
        self.assertTrue(sentinel.is_file(), "a later successful update must preserve unfinished recovery")
        self.assertEqual(sentinel.read_bytes(), self.old)
        self.assertIn("RESTART_ATTEMPTS=1", result.stdout)

    def test_success_prunes_only_completed_older_backups(self):
        previous = self.app / "updates/backup-20200101-000000"
        previous.mkdir()
        (previous / "golf.exe").write_bytes(self.old)
        (previous / ".update-complete").write_text("ok")
        result = self.run_apply()
        self.assertEqual(result.returncode, 0)
        self.assertFalse(previous.exists())
        self.assertEqual((self.app / "golf.exe").read_bytes(), b"new-program")
        self.assertTrue(self.old_copies(), "the current successful update retains its own old payload")

    def test_marker_attribute_failure_preserves_older_completed_backup(self):
        previous = self.app / "updates/backup-20200101-000000"
        previous.mkdir()
        sentinel = previous / "golf.exe"
        sentinel.write_bytes(self.old)
        (previous / ".update-complete").write_text("ok")
        result = self.run_apply(fail_attributes=2)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("cannot inspect backup marker", result.stderr)
        self.assertTrue(sentinel.is_file(), "an unreadable completion marker must preserve the old payload")
        self.assertEqual(sentinel.read_bytes(), self.old)
        self.assertTrue((previous / ".update-complete").is_file())
        self.assertIn("RESTART_ATTEMPTS=1", result.stdout)

    def test_marked_backup_pruning_unlinks_junction_without_deleting_target(self):
        previous = self.app / "updates/backup-20200101-000000"
        previous.mkdir()
        (previous / "golf.exe").write_bytes(self.old)
        (previous / ".update-complete").write_text("ok")
        sentinel_dir = self.case / "junction-sentinel"
        sentinel_dir.mkdir()
        sentinel_file = sentinel_dir / "keep.txt"
        sentinel_file.write_bytes(b"preserve target contents")
        junction = previous / "linked-directory"
        self.assert_case_owned(previous)
        self.assert_case_owned(sentinel_dir)
        comspec = os.environ.get("COMSPEC", "cmd.exe")
        linked = subprocess.run(
            f'"{comspec}" /d /c mklink /J "{junction}" "{sentinel_dir}"',
            capture_output=True, text=True,
        )
        self.assertEqual(linked.returncode, 0, linked.stdout + linked.stderr)
        self.assertTrue(junction.is_dir())
        self.assert_case_owned(junction.parent)
        self.assert_case_owned(junction)
        self.assert_case_owned(sentinel_file)

        result = self.run_apply()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(junction.exists())
        self.assertFalse(previous.exists())
        self.assertTrue(sentinel_file.is_file())
        self.assertEqual(sentinel_file.read_bytes(), b"preserve target contents")

if __name__ == "__main__":
    unittest.main(argv=[__file__, *remaining])
