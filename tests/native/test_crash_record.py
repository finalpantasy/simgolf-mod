"""A real access violation still leaves diagnostics with both CRT streams closed."""
from pathlib import Path
import re
import subprocess
root = Path(__file__).resolve().parents[2]
out = root/'build/crash-record'
out.mkdir(parents=True,exist_ok=True)
compiler = Path('F:/dev/tools_ext/llvm/bin/clang-cl.exe')
if not compiler.is_file(): raise SystemExit(3)
exe=out/'fixture.exe'
subprocess.run([str(compiler),'--target=i686-pc-windows-msvc','/nologo','/MT','/W4','/O2',
               '/D_CRT_SECURE_NO_WARNINGS','/Iport/src','tests/native/test_crash_record.c',
               f'/Fe{exe}',f'/Fo{out}/'],cwd=root,check=True)
log=out/'closed-streams.log'
log.write_bytes(b'')
sidecar=Path(str(log)+'.crash.txt')
if sidecar.exists(): sidecar.unlink()
result=subprocess.run([str(exe),str(log)],cwd=root,timeout=15)
assert result.returncode==3,result.returncode
assert log.read_bytes()==b''
text=sidecar.read_text()
assert 'exception c0000005 at ' in text,text
assert 'parameters 2 00000001 00000040' in text,text
for register in ['EIP','ESP','EBP','EAX','EBX','ECX','EDX','ESI','EDI']:
    assert re.search(register+r' [0-9a-f]{8}',text),text
assert re.search(r'EIP (?!00000000)[0-9a-f]{8}',text)
assert 'stack ' in text
assert re.search(r'module [0-9a-f]{8} size [0-9a-f]{8} fixture.exe \[fault\]',text),text
assert re.search(r'module [0-9a-f]{8} size [0-9a-f]{8} KERNEL32.DLL',text,re.I),text
assert str(root).lower() not in text.lower(),text
print('PASS crash record: real Windows access violation, closed streams, CPU/stack, fault module and loaded DLL ranges preserved without directory names')
for mode in ("transient", "unavailable"):
    result = subprocess.run([str(exe), str(log), mode, "cpp"], cwd=root, timeout=15)
    assert result.returncode == 3, result.returncode
    text = sidecar.read_text()
    assert "exception e06d7363 at " in text
    assert "parameter 2 abcdef01" in text
    if mode == "transient":
        assert re.search(r"module [0-9a-f]{8} size [0-9a-f]{8} fixture.exe", text), text
        assert "module snapshot failed" not in text
    else:
        assert "module snapshot failed error 8" in text
        assert re.search(r"fault module [0-9a-f]{8} .*\.dll", text, re.I), text
    assert str(root).lower() not in text.lower()
print("PASS crash record: transient snapshot retries, permanent failure fallback and C++ exception metadata")
