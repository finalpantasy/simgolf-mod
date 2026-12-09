"""Tests for sgupdate.exe (task-80): prepare/apply, rollback, and the native update handoff.
   python tests/release/test_updater.py [path\to\sgupdate.exe]
Runs on a temp folder with fake files; no game, no network."""
import ctypes, hashlib, os, pathlib, shutil, subprocess, sys, tempfile, time, unittest

EXE = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith(".exe") else "build/native/sgupdate.exe")
C_COMPILER = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.environ.get("SIMGOLF_TEST_C_COMPILER")
sys.argv = sys.argv[:1]
TAR = os.path.join(os.environ.get("SystemRoot", "C:\Windows"), "System32", "tar.exe")

PROGRAM_OLD = {"golf.exe": b"OLD-GAME-EXE", "SDL2.dll": b"old-sdl", "version.txt": b"old 0.1.0",
               "ui/frosted_mint.toml": b"old tokens", "fonts/f.ttf": b"old font", "data/tables/t.json": b"old table"}
PROGRAM_NEW = {"golf.exe": b"NEW-GAME-EXE-LONGER", "SDL2.dll": b"new-sdl", "version.txt": b"new 0.2.0",
               "ui/frosted_mint.toml": b"new tokens", "ui/updates.json": b"{}", "fonts/f.ttf": b"new font", "data/tables/t.json": b"new table",
               "sgupdate.exe": b"new updater"}
PLAYER = {"golf.ini": b"[golf]\nmap_scale=4\n", "options.ini": b"[ui]\nfrontend=original\n", "mods.ini": b"mods",
          "Saved Games/Course.sve": b"\x00\x01save", "image/golf.bin": b"the player's own game file", "image/jgld.bin": b"x",
          "art/hd/pack.bin": b"HD art pack", "mods/mymod/mod.toml": b"[mod]\nid='mymod'\n", "mods/mymod/data.json": b"{}"}

def put(root, files):
    for rel, data in files.items():
        p = os.path.join(root, *rel.split("/"))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "wb").write(data)

def snapshot(root, skip=("updates",)):
    out = {}
    for d, dirs, fs in os.walk(root):
        dirs[:] = [x for x in dirs if not (os.path.relpath(os.path.join(d, x), root) in skip)]
        for f in fs:
            p = os.path.join(d, f)
            out[os.path.relpath(p, root).replace("\\", "/")] = open(p, "rb").read()
    return out

class Updater(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(prefix="sgupd_")
        self.app = os.path.join(self.t, "game", "app")
        put(self.app, PROGRAM_OLD); put(self.app, PLAYER)
        rel = os.path.join(self.t, "rel", "SimGolf-Remastered-v0.2.0")
        put(os.path.join(rel, "app"), PROGRAM_NEW)
        open(os.path.join(rel, "README.txt"), "w").write("x")
        self.zip = os.path.join(self.t, "SimGolf-Remastered-v0.2.0-windows.zip")
        subprocess.check_call([TAR, "-a", "-cf", self.zip, "-C", os.path.join(self.t, "rel"), "SimGolf-Remastered-v0.2.0"])
        self.sha = self.zip + ".sha256"
        h = hashlib.sha256(open(self.zip, "rb").read()).hexdigest()
        open(self.sha, "w").write(h + "  " + os.path.basename(self.zip) + "\n")
        self.stage = os.path.join(self.app, "updates", "stage-0.2.0")
    def tearDown(self): shutil.rmtree(self.t, ignore_errors=True)
    def run_(self, *a): return subprocess.run([EXE, *a], capture_output=True, text=True)
    def prepare(self): return self.run_("--prepare", "--zip", self.zip, "--sha", self.sha, "--stage", self.stage)
    def apply(self, *extra): return self.run_("--apply", "--app", self.app, "--stage", os.path.join(self.stage, "app"), *extra)

    def test_good_update(self):
        before = snapshot(self.app)
        r = self.prepare(); self.assertEqual(r.returncode, 0, r.stderr)
        r = self.apply(); self.assertEqual(r.returncode, 0, r.stderr)
        after = snapshot(self.app)
        for rel, data in PROGRAM_NEW.items(): self.assertEqual(after[rel], data, rel)       # program files are the new ones
        for rel, data in PLAYER.items(): self.assertEqual(after[rel], data, rel)            # the player's files are untouched, byte for byte
        self.assertEqual(sorted(k for k in after if k not in PROGRAM_NEW and k not in PLAYER), ["Sim Golf Remastered.exe"])
        bk = [d for d in os.listdir(os.path.join(self.app, "updates")) if d.startswith("backup-")]
        self.assertEqual(len(bk), 1)                                                         # the old program files are kept
        self.assertEqual(open(os.path.join(self.app, "updates", bk[0], "golf.exe"), "rb").read(), b"OLD-GAME-EXE")
        self.assertFalse(os.path.exists(self.stage))                                         # the unpacked copy is cleaned up
        self.assertEqual(before["golf.ini"], after["golf.ini"])
        self.assertEqual(after["Sim Golf Remastered.exe"], PROGRAM_NEW["golf.exe"])

    def test_bad_checksum_changes_nothing(self):
        open(self.sha, "w").write("0" * 64 + "  x.zip\n")
        put(os.path.join(self.stage, "app"), {"golf.exe": b"stale staged update"})
        before = snapshot(self.app)
        r = self.prepare(); self.assertEqual(r.returncode, 2, r.stderr)
        self.assertIn("MISMATCH", r.stderr)
        self.assertFalse(os.path.exists(self.stage))
        self.assertEqual(snapshot(self.app), before)

    def test_tampered_zip_is_refused(self):
        open(self.zip, "ab").write(b"x")   # the zip no longer matches its checksum file
        put(os.path.join(self.stage, "app"), {"golf.exe": b"stale staged update"})
        r = self.prepare(); self.assertEqual(r.returncode, 2)
        self.assertFalse(os.path.exists(self.stage))

    @unittest.skipUnless(os.name == "nt", "the handoff proof uses Windows job objects")
    def test_update_handoff_survives_host_job_close_and_restarts(self):
        """The host job kills ordinary children; only the explicit updater breakaway may survive it."""
        from ctypes import wintypes

        class BasicLimit(ctypes.Structure):
            _fields_ = [
                ("PerProcessUserTimeLimit", ctypes.c_longlong), ("PerJobUserTimeLimit", ctypes.c_longlong),
                ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD),
            ]

        class IoCounters(ctypes.Structure):
            _fields_ = [(name, ctypes.c_ulonglong) for name in (
                "ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
                "ReadTransferCount", "WriteTransferCount", "OtherTransferCount",
            )]

        class ExtendedLimit(ctypes.Structure):
            _fields_ = [
                ("BasicLimitInformation", BasicLimit), ("IoInfo", IoCounters),
                ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t),
            ]

        class ProcessEntry(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD), ("th32DefaultHeapID", ctypes.c_size_t),
                ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", ctypes.c_long),
                ("dwFlags", wintypes.DWORD), ("szExeFile", wintypes.WCHAR * 260),
            ]

        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.CreateJobObjectW.restype = wintypes.HANDLE
        kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        kernel.SetInformationJobObject.restype = wintypes.BOOL
        kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        kernel.AssignProcessToJobObject.restype = wintypes.BOOL
        kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.IsProcessInJob.argtypes = [wintypes.HANDLE, wintypes.HANDLE, ctypes.POINTER(wintypes.BOOL)]
        kernel.IsProcessInJob.restype = wintypes.BOOL
        kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        kernel.WaitForSingleObject.restype = wintypes.DWORD
        kernel.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        kernel.GetExitCodeProcess.restype = wintypes.BOOL
        kernel.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
        kernel.TerminateProcess.restype = wintypes.BOOL
        kernel.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
        kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
        kernel.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessEntry)]
        kernel.Process32FirstW.restype = wintypes.BOOL
        kernel.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessEntry)]
        kernel.Process32NextW.restype = wintypes.BOOL
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.CloseHandle.restype = wintypes.BOOL

        def wincheck(ok, operation):
            if not ok:
                raise ctypes.WinError(ctypes.get_last_error(), operation)

        def wait_for_file(path, description, timeout=10):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                if os.path.isfile(path):
                    return
                time.sleep(0.02)
            self.fail("timed out waiting for " + description)

        def direct_children(parent_pid):
            snapshot = kernel.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
            wincheck(snapshot not in (None, 0, ctypes.c_void_p(-1).value), "CreateToolhelp32Snapshot")
            children = []
            try:
                entry = ProcessEntry()
                entry.dwSize = ctypes.sizeof(entry)
                more = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
                while more:
                    if entry.th32ParentProcessID == parent_pid:
                        children.append(entry.th32ProcessID)
                    more = kernel.Process32NextW(snapshot, ctypes.byref(entry))
            finally:
                kernel.CloseHandle(snapshot)
            return children

        def wait_for_children(parent_pid, timeout=10):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                children = direct_children(parent_pid)
                if not children:
                    return
                for child_pid in children:
                    child = kernel.OpenProcess(0x00100000, False, child_pid)  # SYNCHRONIZE
                    if not child and ctypes.get_last_error() == 87:  # child exited after the process snapshot
                        continue
                    wincheck(bool(child), "OpenProcess(restarted game)")
                    try:
                        result = kernel.WaitForSingleObject(child, 100)
                        if result == 0xFFFFFFFF:
                            wincheck(False, "WaitForSingleObject(restarted game)")
                    finally:
                        kernel.CloseHandle(child)
            self.fail("the restarted process did not exit")

        def terminate_children(parent_pid):
            for child_pid in direct_children(parent_pid):
                child = kernel.OpenProcess(0x00100000 | 0x0001, False, child_pid)  # SYNCHRONIZE | PROCESS_TERMINATE
                if not child and ctypes.get_last_error() == 87:  # child exited after the process snapshot
                    continue
                wincheck(bool(child), "OpenProcess(restarted game cleanup)")
                try:
                    if kernel.WaitForSingleObject(child, 0) == 258:
                        if not kernel.TerminateProcess(child, 1):
                            wincheck(kernel.WaitForSingleObject(child, 0) == 0, "TerminateProcess(restarted game)")
                    wincheck(kernel.WaitForSingleObject(child, 5000) == 0, "WaitForSingleObject(restarted game cleanup)")
                finally:
                    kernel.CloseHandle(child)

        # Tie the integration fixture to the two production flags under test.
        repo = pathlib.Path(__file__).resolve().parents[2]
        host_source = (repo / "port/src/port/host_win32.c").read_text(encoding="utf-8")
        update_source = (repo / "port/src/port/update_check.c").read_text(encoding="utf-8")
        self.assertIn("JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK", host_source)
        self.assertIn("CREATE_NO_WINDOW | DETACHED_PROCESS | CREATE_BREAKAWAY_FROM_JOB", update_source)
        self.assertTrue(C_COMPILER, "pass the native C compiler as the second argument")

        with tempfile.TemporaryDirectory(prefix="sgupdate handoff ") as temp:
            root = pathlib.Path(temp)
            app = root / "SimGolf Install With Spaces"
            updates = app / "updates"
            stage_root = updates / "stage-0.2.0"
            stage_app = stage_root / "app"
            app.mkdir(parents=True)
            updates.mkdir()
            put(str(app), PROGRAM_OLD)
            put(str(app), PLAYER)
            (app / "Sim Golf Remastered.exe").write_bytes(b"OLD-LAUNCHER-ALIAS")

            prepared = self.run_("--prepare", "--zip", self.zip, "--sha", self.sha, "--stage", str(stage_root))
            self.assertEqual(prepared.returncode, 0, prepared.stderr)
            # Compile a harmless child that records whether it inherited the host's
            # reserved-range marker, then exits immediately.
            probe_source = root / "relaunch_env_probe.c"
            probe_source.write_text(
                "#include <stdio.h>\n"
                "#include <stdlib.h>\n"
                "int main(void) {\n"
                "  FILE *f = fopen(\"relaunch-env-result.txt\", \"wb\");\n"
                "  if (!f) return 2;\n"
                "  fputs(getenv(\"SIMGOLF_RELAUNCHED\") ? \"set\" : \"unset\", f);\n"
                "  fclose(f);\n"
                "  return 0;\n"
                "}\n",
                encoding="ascii",
            )
            probe_exe = root / "relaunch_env_probe.exe"
            compiled = subprocess.run([
                C_COMPILER, "/nologo", "/O2", "/Fe:" + str(probe_exe), str(probe_source),
                "/link", "/SUBSYSTEM:WINDOWS", "/ENTRY:mainCRTStartup", "/MANIFEST:EMBED",
                "/MANIFESTUAC:level='asInvoker' uiAccess='false'",
            ], cwd=root, capture_output=True, text=True)
            self.assertEqual(compiled.returncode, 0, compiled.stdout + compiled.stderr)
            shutil.copy2(probe_exe, stage_app / "golf.exe")
            new_game = (stage_app / "golf.exe").read_bytes()
            run_updater = updates / "run-sgupdate.exe"
            shutil.copy2(EXE, run_updater)

            ready, begin, stop, updater_pid_file = [str(root / n) for n in ("game-ready", "begin-update", "stop-game", "updater.pid")]
            game_script = root / "game_helper.py"
            game_script.write_text(
                "import os, subprocess, sys, time\n"
                "app, stage, ready, begin, stop, pidfile = sys.argv[1:]\n"
                "open(ready, 'w').write(str(os.getpid()))\n"
                "while not os.path.exists(begin): time.sleep(.01)\n"
                "cmd = [os.path.join(app, 'updates', 'run-sgupdate.exe'), '--apply', '--app', app, '--stage', stage, '--wait-pid', str(os.getpid()), '--restart']\n"
                "flags = subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS | subprocess.CREATE_BREAKAWAY_FROM_JOB\n"
                "child = subprocess.Popen(cmd, cwd=app, creationflags=flags)\n"
                "open(pidfile, 'w').write(str(child.pid))\n"
                "while not os.path.exists(stop): time.sleep(.01)\n",
                encoding="utf-8",
            )

            # This mirrors host_win32.c: the short-lived launcher owns the game in a
            # kill-on-close job and permits explicit breakaway by the update process.
            job = kernel.CreateJobObjectW(None, None)
            wincheck(bool(job), "CreateJobObjectW")
            game = updater = None
            try:
                limits = ExtendedLimit()
                limits.BasicLimitInformation.LimitFlags = 0x2000 | 0x0800  # KILL_ON_JOB_CLOSE | BREAKAWAY_OK
                wincheck(kernel.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)), "SetInformationJobObject")
                game = subprocess.Popen(
                    [sys.executable, str(game_script), str(app), str(stage_app), ready, begin, stop, updater_pid_file],
                    cwd=str(app), creationflags=subprocess.CREATE_NO_WINDOW,
                    env={**os.environ, "SIMGOLF_RELAUNCHED": "1"},
                )
                wait_for_file(ready, "disposable game process")
                wincheck(kernel.AssignProcessToJobObject(job, game._handle), "AssignProcessToJobObject(game)")
                in_job = wintypes.BOOL()
                wincheck(kernel.IsProcessInJob(game._handle, job, ctypes.byref(in_job)), "IsProcessInJob(game)")
                self.assertTrue(in_job.value, "the disposable game must be in the host job")
                pathlib.Path(begin).write_text("go", encoding="ascii")
                wait_for_file(updater_pid_file, "breakaway updater")
                updater_pid = int(pathlib.Path(updater_pid_file).read_text(encoding="ascii"))
                updater = kernel.OpenProcess(0x00100000 | 0x001000 | 0x0001, False, updater_pid)  # SYNCHRONIZE | QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE
                wincheck(bool(updater), "OpenProcess(updater)")
                in_job = wintypes.BOOL()
                wincheck(kernel.IsProcessInJob(updater, job, ctypes.byref(in_job)), "IsProcessInJob(updater)")
                self.assertFalse(in_job.value, "the updater must explicitly break away from the host job")

                log = updates / "update.log"
                wait_for_file(str(log), "updater apply log")
                self.assertIn("apply: app", log.read_text(encoding="utf-8", errors="replace"))
                self.assertEqual((app / "golf.exe").read_bytes(), PROGRAM_OLD["golf.exe"], "the updater waits for the game to exit")
                pathlib.Path(stop).write_text("quit", encoding="ascii")
                game.wait(timeout=10)
                self.assertEqual(game.returncode, 0)

                # The host launcher now closes its job. The explicitly detached updater
                # must survive that close, replace both entry-point aliases, then restart.
                wincheck(kernel.CloseHandle(job), "CloseHandle(job)")
                job = None
                self.assertEqual(kernel.WaitForSingleObject(updater, 30000), 0, "updater did not finish after the game exited")
                code = wintypes.DWORD()
                wincheck(kernel.GetExitCodeProcess(updater, ctypes.byref(code)), "GetExitCodeProcess(updater)")
                self.assertEqual(code.value, 0)
                wait_for_children(updater_pid)

                after = snapshot(str(app))
                self.assertEqual(after["golf.exe"], new_game)
                self.assertEqual(after["Sim Golf Remastered.exe"], new_game)
                for rel, data in PLAYER.items():
                    self.assertEqual(after[rel], data, rel)
                self.assertEqual((updates / "last_update.txt").read_text(encoding="ascii").strip(), "ok")
                self.assertIn("game started again", log.read_text(encoding="utf-8", errors="replace"))
                marker_result = app / "relaunch-env-result.txt"
                wait_for_file(str(marker_result), "restarted child's environment probe")
                self.assertEqual(marker_result.read_text(encoding="ascii"), "unset",
                                 "the replacement game must not inherit SIMGOLF_RELAUNCHED")
                backup = next(p for p in updates.iterdir() if p.name.startswith("backup-"))
                self.assertEqual((backup / "golf.exe").read_bytes(), PROGRAM_OLD["golf.exe"])
                self.assertEqual((backup / "Sim Golf Remastered.exe").read_bytes(), b"OLD-LAUNCHER-ALIAS")
                self.assertFalse(stage_root.exists(), "successful apply removes the unpacked stage")
            finally:
                failure_in_flight = sys.exc_info()[0] is not None
                cleanup_errors = []
                if job:
                    try:
                        wincheck(kernel.CloseHandle(job), "CloseHandle(job cleanup)")
                    except Exception as exc:
                        cleanup_errors.append(exc)
                    job = None
                if game:
                    try:
                        if game.poll() is None:
                            try:
                                game.terminate()
                            except ProcessLookupError:
                                pass
                            game.wait(timeout=5)
                    except Exception as exc:
                        cleanup_errors.append(exc)
                if updater:
                    try:
                        result = kernel.WaitForSingleObject(updater, 2000)
                        if result == 258:
                            if not kernel.TerminateProcess(updater, 1):
                                wincheck(kernel.WaitForSingleObject(updater, 0) == 0, "TerminateProcess(owned updater)")
                            result = kernel.WaitForSingleObject(updater, 5000)
                        wincheck(result == 0, "WaitForSingleObject(owned updater cleanup)")
                    except Exception as exc:
                        cleanup_errors.append(exc)
                    if updater_pid:
                        try:
                            terminate_children(updater_pid)
                        except Exception as exc:
                            cleanup_errors.append(exc)
                    kernel.CloseHandle(updater)
                if cleanup_errors and not failure_in_flight:
                    raise cleanup_errors[0]

    def test_rollback_on_failure(self):
        open(os.path.join(self.app,"Sim Golf Remastered.exe"),"wb").write(PROGRAM_OLD["golf.exe"])
        before = snapshot(self.app)
        self.assertEqual(self.prepare().returncode, 0)
        r = self.apply("--fail-after", "4"); self.assertEqual(r.returncode, 1, r.stderr)
        self.assertIn("rolling back", r.stderr)
        after = snapshot(self.app, skip=("updates",))
        self.assertEqual(after, before)                                                      # every file back, byte for byte, nothing new left

if __name__ == "__main__":
    unittest.main(verbosity=2)
