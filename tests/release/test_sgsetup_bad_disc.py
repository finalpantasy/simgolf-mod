"""tests/release/test_sgsetup_bad_disc.py <sgsetup.exe> (card task-114p): damaged discs make the installer's worker
stop with "error: ..." and exit code 1 or 2, never crash (a crash exit code is 0xC0000005 or similar) or allocate
gigabytes. Four tiny images are built here; golf_nocd.exe from the game folder is only the program file argument."""
import os, struct, subprocess, sys, tempfile

exe = sys.argv[1]
GOLF = os.environ.get('SIMGOLF_SETUP_NOCD') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'game', 'golf_nocd.exe')   # a real program, so the worker gets as far as reading the disc
if not os.path.exists(GOLF):
    print('cannot run: game/golf_nocd.exe missing'); sys.exit(3)
fails = 0


def run(name, iso_bytes):
    global fails
    d = tempfile.mkdtemp()
    iso = os.path.join(d, 'bad.iso')
    open(iso, 'wb').write(iso_bytes)
    p = subprocess.run([exe, 'install', iso, GOLF, os.path.join(d, 'out')], capture_output=True, timeout=60)
    ok = p.returncode in (1, 2) and b'error:' in p.stderr
    print(('ok   ' if ok else 'FAIL ') + name + ' -> exit %d %s' % (p.returncode & 0xffffffff, p.stderr.decode(errors='replace').strip()[:80]))
    if not ok:
        fails += 1


def image(root_lba, root_size, records=b'', sectors=20):
    iso = bytearray(2048 * sectors)
    pvd = 16 * 2048
    iso[pvd] = 1
    iso[pvd + 1:pvd + 6] = b'CD001'
    rec = bytearray(34)
    rec[0] = 34
    rec[2:6] = struct.pack('<I', root_lba)
    rec[10:14] = struct.pack('<I', root_size)
    rec[25] = 2
    rec[32] = 1
    iso[pvd + 156:pvd + 190] = rec
    iso[root_lba * 2048:root_lba * 2048 + len(records)] = records
    return bytes(iso)


def record(name_len, rec_len):
    r = bytearray(rec_len)
    r[0] = rec_len
    r[32] = name_len
    return bytes(r)


run('root folder claims 4 GB', image(18, 0xFFFFFFF0))
run('record length shorter than its header', image(18, 2048, bytes([5, 0, 0, 0, 0])))
run('name longer than its record', image(18, 2048, record(200, 40)))
run('record runs past the end of the folder', image(18, 2048, b'\0' * 2000 + record(4, 120)))
sys.exit(1 if fails else 0)
