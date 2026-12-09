from pathlib import Path
import subprocess,hashlib
R=Path(__file__).resolve().parents[2];O=R/'build/builtin-defaults-tests';mods=O/'mods';fallback=O/'ui/builtin-mods'
def manifest(root,id,version):
 p=root/id/'mod.toml';p.parent.mkdir(parents=True,exist_ok=True);p.write_text(f'id="{id}"\nname="{id}"\nversion="{version}"\nauthors=["test"]\nplatform="^1.0"\ngame=">=1.2.0"\n');return p
existing=manifest(mods/'builtin','preserved','9.0.0')
manifest(fallback,'preserved','0.1.0');manifest(fallback,'new_optional','0.1.0')
order=mods/'load_order.toml';order.write_text('active="default"\n[profiles.default]\nmods=["preserved"]\n[profiles.optional]\nmods=["preserved","new_optional"]\n')
protected={p:hashlib.sha256(p.read_bytes()).hexdigest() for p in O.rglob('*') if p.is_file()}
p=subprocess.run([str(R/'build/native/mods_tests.exe'),'--builtin-defaults',str(mods)],text=True,capture_output=True,timeout=30)
print(p.stdout+p.stderr);assert p.returncode==0
assert not (mods/'builtin/new_optional').exists()
assert all(hashlib.sha256(p.read_bytes()).hexdigest()==h for p,h in protected.items())
print('PASS read-only legacy discovery, installed edit precedence, explicit enable and vanilla')
