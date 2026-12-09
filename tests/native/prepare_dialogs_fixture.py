"""Create fresh, isolated 50x50 saves for the native dialog input test."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import uuid


if len(sys.argv) > 2:
    raise SystemExit("usage: prepare_dialogs_fixture.py [repository-root]")

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else Path(__file__).resolve().parents[2]
SOURCE = ROOT / "game" / "Saved Games" / "Ocean's Edge 12 June 2001.sve"
EXPECTED = "252d345375597b4ad432cb1817c4d4768399c7519ec315b14b5b2274f7cdd5d9"


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


if not SOURCE.is_file() or sha256(SOURCE) != EXPECTED:
    raise RuntimeError("The known 50x50 dialog save fixture is missing or changed")

base = (ROOT / "build" / "tmp").resolve()
base.mkdir(parents=True, exist_ok=True)
dest = base / ("dialogs-fixture-" + uuid.uuid4().hex)
if dest.resolve().parent != base:
    raise RuntimeError("The isolated dialog folder must stay directly under build/tmp")
dest.mkdir(exist_ok=False)

result = subprocess.run(
    [
        "robocopy",
        str(ROOT / "game"),
        str(dest),
        "/E",
        "/XD",
        "Docs",
        "Saved Games",
        "Snapshots",
        "/XF",
        "*.exe",
        "/NFL",
        "/NDL",
        "/NJH",
        "/NJS",
        "/NP",
    ],
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
    check=False,
)
if not 0 <= result.returncode < 8:
    raise RuntimeError("Cannot create the isolated dialog game folder")

saves = dest / "Saved Games"
saves.mkdir(exist_ok=False)
fixture_names = []
for i in range(5):
    target = saves / f"Dialog Fixture {i:02d}.sve"
    shutil.copyfile(SOURCE, target)
    if sha256(target) != EXPECTED:
        raise RuntimeError(f"Copied save failed SHA256 validation: {target.name}")
    fixture_names.append(target.name)
    for suffix in (".mods.toml", ".camera-tiles"):
        companion = Path(str(SOURCE) + suffix)
        if companion.is_file():
            shutil.copyfile(companion, Path(str(target) + suffix))

manifest = {
    "source_sha256": EXPECTED,
    "files": fixture_names,
    "copies": len(fixture_names),
    "map": "known original 50x50",
    "user_saves_imported": False,
}
(dest / "dialog-fixture.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
print(dest.as_posix())
