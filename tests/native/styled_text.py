"""Exercise the actual styled-text override with guard-page allocations, no game/window/audio."""
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parents[2]
out=root/'build/styled-text-contract'
subprocess.run(['cmake','-S',str(root/'tests/native/styled_text_fixture'),'-B',str(out),'-G','Ninja','-DCMAKE_TOOLCHAIN_FILE='+str(root/'port/cmake/clang-cl-x86.cmake')],check=True)
subprocess.run(['cmake','--build',str(out),'--target','styled_text'],check=True)
subprocess.run([str(out/'styled_text.exe')],check=True)
