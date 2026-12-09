"""Native worker and quiet PowerShell tests using a synthetic installed folder.

test_game_folder.py <sgsetup_fixture.exe> [<real 1.02 no-CD golf.exe>]
The fixture worker differs only in its compiled data fingerprints. The program
check is unchanged. No game is launched or downloaded.
"""
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
WORKER = Path(sys.argv[1]).resolve()
NOCD = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else None
sys.argv[1:] = []
DATA = b'fixture data\n'
DLL = bytearray(512)
DLL[:2] = b'MZ'
struct.pack_into('<I', DLL, 0x3c, 64)
DLL[64:68] = b'PE\0\0'
struct.pack_into('<H', DLL, 84, 224)
struct.pack_into('<H', DLL, 88, 0x10b)  # a valid PE32 optional header
struct.pack_into('<I', DLL, 144, 4096)
struct.pack_into('<I', DLL, 148, 512)
DLL = bytes(DLL)


class FolderTests(unittest.TestCase):
    def setUp(self):
        fixtures = ROOT / 'build/setup-fixtures'
        fixtures.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(prefix='simgolf-folder-', dir=fixtures)
        self.root = Path(self.temp.name)
        self.source = self.root / 'old game [folder]'
        (self.source / 'Data').mkdir(parents=True)
        (self.source / 'Data/game.dat').write_bytes(DATA)
        (self.source / 'jgld.dll').write_bytes(DLL)
        (self.source / 'golf.exe').write_bytes(b'old 1.03 program, never imported')
        (self.source / 'Saved Games').mkdir()
        (self.source / 'Saved Games/personal.sve').write_bytes(b'private save')
        self.out = self.root / 'remaster [folder]'

    def tearDown(self):
        self.temp.cleanup()

    def run_worker(self, *args):
        return subprocess.run([str(WORKER), *map(str, args)], capture_output=True, timeout=30)

    def test_clean_fake_folder(self):
        result = self.run_worker('check-folder', self.source)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(b'ok 2 game files checked', result.stdout)

    def test_all_missing_and_changed_files_listed(self):
        (self.source / 'Data/game.dat').write_bytes(b'x' * len(DATA))
        (self.source / 'jgld.dll').unlink()
        result = self.run_worker('check-folder', self.source)
        self.assertEqual(result.returncode, 2)
        self.assertIn(b'changed game file: Data/game.dat', result.stderr)
        self.assertIn(b'missing or unreadable game file: jgld.dll', result.stderr)
        self.assertFalse(self.out.exists())

    def test_wrong_size(self):
        (self.source / 'Data/game.dat').write_bytes(b'x')
        result = self.run_worker('check-folder', self.source)
        self.assertEqual(result.returncode, 2)
        self.assertIn(b'changed game file: Data/game.dat', result.stderr)

    def test_executable_is_not_a_folder(self):
        result = self.run_worker('check-folder', self.source / 'golf.exe')
        self.assertEqual(result.returncode, 2)
        self.assertIn(b'choose the existing SimGolf folder', result.stderr)

    def test_linked_data_folder_rejected(self):
        (self.source / 'Data/game.dat').unlink()
        (self.source / 'Data').rmdir()
        other = self.root / 'linked-data'
        other.mkdir()
        (other / 'game.dat').write_bytes(DATA)
        junction = self.source / 'Data'
        p = subprocess.run(['cmd', '/c', 'mklink', '/J', str(junction), str(other)], capture_output=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        try:
            result = self.run_worker('check-folder', self.source)
            self.assertEqual(result.returncode, 2)
            self.assertIn(b'Data/game.dat', result.stderr)
        finally:
            os.rmdir(junction)  # Remove only our junction, without traversing its target.

    def test_linked_destination_rejected_before_copy(self):
        junction = self.out
        p = subprocess.run(['cmd', '/c', 'mklink', '/J', str(junction), str(self.source)], capture_output=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        try:
            package = self.setup_package()
            result = self.run_setup(package, '-GameDir', self.source, '-NoCd', self.source / 'golf.exe')
            self.assertEqual(result.returncode, 1)
            self.assertIn(b'junctions or symbolic links', result.stdout)
            result = self.run_worker('install', '--game-dir', self.source, self.source / 'golf.exe', junction)
            self.assertEqual(result.returncode, 2)
            self.assertIn(b'junctions or symbolic links', result.stderr)
            self.assertFalse((self.source / 'game').exists())
        finally:
            os.rmdir(junction)

    def test_link_inside_existing_destination_rejected(self):
        self.out.mkdir()
        junction = self.out / 'game'
        p = subprocess.run(['cmd', '/c', 'mklink', '/J', str(junction), str(self.source)], capture_output=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        try:
            package = self.setup_package()
            result = self.run_setup(package, '-GameDir', self.source, '-NoCd', self.source / 'golf.exe')
            self.assertEqual(result.returncode, 1)
            self.assertIn(b'junctions or symbolic links', result.stdout)
            result = self.run_worker('install', '--game-dir', self.source, self.source / 'golf.exe', self.out)
            self.assertEqual(result.returncode, 2)
            self.assertIn(b'junctions or symbolic links', result.stderr)
            self.assertFalse((self.source / 'game').exists())
        finally:
            os.rmdir(junction)

    def test_103_program_rejected_before_writes(self):
        for source_args in ([self.source], ['--game-dir', self.source]):
            result = self.run_worker('install', *source_args, self.source / 'golf.exe', self.out)
            self.assertEqual(result.returncode, 2)
            self.assertIn(b'1.03 golf.exe cannot replace it', result.stderr)
            self.assertFalse(self.out.exists())

    @unittest.skipUnless(NOCD, 'real supplied 1.02 program not provided')
    def test_install_and_overlap_and_no_write_on_mismatch(self):
        worker = self.root / 'worker'
        worker.mkdir()
        shutil.copy2(WORKER, worker / 'sgsetup.exe')
        (worker / 'jgld-nops.json').write_text('[]')
        p = subprocess.run([str(worker / 'sgsetup.exe'), 'install', '--game-dir',
                            str(self.source), str(NOCD), str(self.out)], capture_output=True, timeout=30)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual((self.out / 'game/Data/game.dat').read_bytes(), DATA)
        self.assertEqual((self.out / 'game/jgld.dll').read_bytes(), DLL)
        self.assertEqual((self.out / 'image/jgld.bin').stat().st_size, 4096)
        self.assertFalse((self.out / 'game/golf.exe').exists())
        self.assertFalse((self.out / 'game/Saved Games').exists())
        for target in (self.source, self.source / 'nested', self.root):
            result = self.run_worker('install', '--game-dir', self.source, NOCD, target)
            self.assertEqual(result.returncode, 2)
            self.assertIn(b'separate install folder', result.stderr)
        (self.source / 'Data/game.dat').write_bytes(b'x' * len(DATA))
        result = self.run_worker('install', '--game-dir', self.source, NOCD, self.root / 'bad')
        self.assertEqual(result.returncode, 2)
        self.assertFalse((self.root / 'bad').exists())

    def setup_package(self):
        package = self.root / 'setup'
        app = package / 'app'
        app.mkdir(parents=True)
        for name in ('setup.ps1', 'copy_app.ps1'):
            shutil.copy2(ROOT / 'tools/release/setup' / name, package / name)
        shutil.copy2(WORKER, app / 'sgsetup.exe')
        (app / 'jgld-nops.json').write_text('[]')
        (app / 'golf.exe').write_bytes(b'our app placeholder, never launched')
        (app / 'golf.ini.template').write_text('[paths]\ngame=game\n')
        return package

    def run_setup(self, package, *args):
        env = os.environ.copy()
        # The host may pass PowerShell 7's module path to Windows PowerShell 5.1.
        env['PSMODULEPATH'] = str(Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/Modules')
        return subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass',
                               '-File', str(package / 'setup.ps1'), '-Dir', str(self.out),
                               '-Hd', 'no', '-NoShortcut', '-Quiet', *map(str, args)],
                              capture_output=True, timeout=40, env=env)

    def test_quiet_missing_and_conflicting_arguments(self):
        package = self.setup_package()
        for args in ([], ['-GameDir', self.source],
                     ['-Disc', 'disc.iso', '-GameDir', self.source, '-NoCd', 'golf.exe']):
            result = self.run_setup(package, *args)
            self.assertEqual(result.returncode, 1)
            self.assertFalse(self.out.exists())

    @unittest.skipUnless(NOCD, 'real supplied 1.02 program not provided')
    def test_quiet_setup_fake_folder_and_mismatch(self):
        package = self.setup_package()
        result = self.run_setup(package, '-GameDir', self.source, '-NoCd', NOCD)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((self.out / 'game/Data/game.dat').read_bytes(), DATA)
        self.assertTrue((self.out / 'image/golf.bin').exists())
        self.assertEqual((self.out / 'Sim Golf Remastered.exe').read_bytes(),(self.out / 'golf.exe').read_bytes())
        self.assertFalse((self.out / 'sgsetup.exe').exists())
        self.assertEqual((self.source / 'Saved Games/personal.sve').read_bytes(), b'private save')
        shutil.rmtree(self.out)
        (self.source / 'Data/game.dat').write_bytes(b'x' * len(DATA))
        (self.source / 'jgld.dll').unlink()
        result = self.run_setup(package, '-GameDir', self.source, '-NoCd', NOCD)
        self.assertEqual(result.returncode, 1)
        self.assertIn(b'Data/game.dat', result.stdout)
        self.assertIn(b'jgld.dll', result.stdout)
        self.assertFalse(self.out.exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
