#!/usr/bin/env python3
"""Compile and exercise the production rp_pair_row against the production snapshot types.

Usage from a checkout:
  python tests/native/pairing_snapshot.py

Usage while the test lives in an isolated packet:
  python F:/dev/simgolf-workers/pairing-snapshot-test/tests/native/pairing_snapshot.py --root F:/dev/simgolf-coord

The test extracts the actual RpItem/RpSnap declarations and rp_pair_row() body,
then links them into a tiny x86 fixture. It never launches the game or SDL.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


HEADER = Path("port/src/port/reports_frosted.h")
KIND_HEADER = Path("port/src/port/reports_kinds.h")
SOURCE = Path("port/src/port/reports_game.c")
PRE_FIX_FUNCTION = """void rp_pair_row(int index) {
  g_pair_row = g_kind == RP_PAIRING && index >= 0 && index < 16 ? index : -1;
}"""


def fail(message: str) -> "NoReturn":
    print(f"pairing snapshot test setup error: {message}", file=sys.stderr)
    raise SystemExit(2)


def extract_braced_function(source: str, signature: str) -> str:
    match = re.search(signature, source)
    if not match:
        fail("could not find production rp_pair_row(int index)")
    opening = source.find("{", match.start())
    if opening < 0:
        fail("production rp_pair_row has no function body")

    depth = 0
    state = "code"
    i = opening
    while i < len(source):
        c = source[i]
        nxt = source[i + 1] if i + 1 < len(source) else ""
        if state == "code":
            if c == "/" and nxt == "*":
                state = "block-comment"
                i += 2
                continue
            if c == "/" and nxt == "/":
                state = "line-comment"
                i += 2
                continue
            if c == '"':
                state = "string"
            elif c == "'":
                state = "char"
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    return source[match.start() : i + 1]
        elif state == "block-comment":
            if c == "*" and nxt == "/":
                state = "code"
                i += 2
                continue
        elif state == "line-comment":
            if c == "\n":
                state = "code"
        elif state == "string" or state == "char":
            if c == "\\":
                i += 2
                continue
            if (state == "string" and c == '"') or (state == "char" and c == "'"):
                state = "code"
        i += 1
    fail("unterminated production rp_pair_row body")


def extract_typedef(header: str, name: str) -> str:
    pattern = rf"typedef\s+struct\s*\{{[^{{}}]*\}}\s*{re.escape(name)}\s*;"
    match = re.search(pattern, header, re.DOTALL)
    if not match:
        fail(f"could not find production typedef {name}")
    return match.group(0)


def extract_define(header: str, name: str) -> str:
    match = re.search(rf"^\s*#define\s+{re.escape(name)}\s+[^\r\n]+", header, re.MULTILINE)
    if not match:
        fail(f"could not find production #define {name}")
    return match.group(0).strip()


def c_harness(header: str, kind_header: str, function: str, map_header: str) -> str:
    enums = re.findall(r"enum\s*\{.*?\}\s*;", header + "\n" + kind_header, re.DOTALL)
    kind_enum = next((e for e in enums if re.search(r"\bRP_PAIRING\s*=", e)), None)
    item_enum = next((e for e in enums if re.search(r"\bRP_IT_TEXT\s*=", e)), None)
    if not kind_enum or not item_enum:
        fail("could not find production report-kind and item-kind enums")

    definitions = "\n".join(
        [
            extract_define(header, "RP_MAGIC"),
            extract_define(header, "RP_ITEMS"),
            extract_define(header, "RP_TEXT"),
            kind_enum,
            item_enum,
            extract_typedef(header, "RpItem"),
            extract_define(map_header, "UI_MAP_SIDE"),
            extract_define(map_header, "UI_MAP_CELLS"),
            re.search(r"typedef\s+struct\s*\{.*?\}\s*UiCourseMap\s*;", map_header, re.DOTALL).group(0),
            extract_typedef(header, "RpSnap"),
        ]
    )

    return f"""/* generated test fixture; production declarations/body are embedded verbatim */
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

{definitions}

static int g_kind;
static int g_on;
static int g_dirty;
static int g_pair_row = -1;
static RpSnap g_snap;

{function}

static int failures;
#define CHECK(test, label) do {{ \\
  if (test) printf("PASS: %s\\n", label); \\
  else {{ fprintf(stderr, "FAIL: %s\\n", label); failures++; }} \\
}} while (0)

static void add_item(int type, int group, int x, int y, const char *text) {{
  RpItem *item = &g_snap.it[g_snap.n++];
  memset(item, 0, sizeof *item);
  item->type = (uint8_t)type;
  item->group = (uint8_t)group;
  item->x = (int16_t)x;
  item->y = (int16_t)y;
  if (text) snprintf(item->s, sizeof item->s, "%s", text);
}}

static int has_text(int group, const char *text) {{
  int found = 0;
  for (int i = 0; i < g_snap.n; i++) {{
    RpItem *item = &g_snap.it[i];
    if (item->type == RP_IT_TEXT && item->group == (uint8_t)group && strcmp(item->s, text) == 0) found++;
  }}
  return found;
}}

static int count_text_group(int group) {{
  int found = 0;
  for (int i = 0; i < g_snap.n; i++)
    found += g_snap.it[i].type == RP_IT_TEXT && g_snap.it[i].group == (uint8_t)group;
  return found;
}}

static int count_type_group(int type, int group) {{
  int found = 0;
  for (int i = 0; i < g_snap.n; i++)
    found += g_snap.it[i].type == type && g_snap.it[i].group == (uint8_t)group;
  return found;
}}

static void seed_snapshot(void) {{
  memset(&g_snap, 0, sizeof g_snap);
  g_snap.magic = RP_MAGIC;
  g_snap.serial = 0x13579bdfu;
  g_snap.kind = RP_PAIRING;
  snprintf(g_snap.title, sizeof g_snap.title, "Pairing test title");
  for (int i = 0; i < 8; i++) g_snap.ext[i] = 1000 + i;
  snprintf(g_snap.bio, sizeof g_snap.bio, "snapshot metadata sentinel");

  /* Two distinct positions model fields whose original y coordinates shift between redraws. */
  add_item(RP_IT_TEXT, 0, 150, 240, "old row 0 role");
  add_item(RP_IT_TEXT, 0, 150, 264, "old row 0 trait");
  add_item(RP_IT_TEXT, 1, 450, 240, "row 1 role");
  add_item(RP_IT_TEXT, 2, 150, 376, "row 2 role");
  add_item(RP_IT_TEXT, 0xff, 300, 14, "heading item");
  add_item(RP_IT_RECT, 0, 150, 200, NULL);
}}

static void run_enabled_pairing_case(void) {{
  seed_snapshot();
  RpSnap metadata = g_snap;
  g_kind = RP_PAIRING;
  g_on = 1;
  g_dirty = 0;
  rp_pair_row(0);
  CHECK(g_pair_row == 0, "valid row becomes the active recording group");
  CHECK(g_dirty == 1, "redrawing the row marks the native page dirty");
  CHECK(count_text_group(0) == 0, "all old text for the redrawn row is removed, including shifted fields");
  CHECK(!has_text(0, "old row 0 role") && !has_text(0, "old row 0 trait"), "stale row details cannot be concatenated into the new card");
  CHECK(has_text(1, "row 1 role") && has_text(2, "row 2 role"), "other golfer rows remain intact");
  CHECK(has_text(0xff, "heading item"), "heading text remains intact");
  CHECK(count_type_group(RP_IT_RECT, 0) == 1, "non-text content in the same group remains intact");
  CHECK(g_snap.magic == metadata.magic && g_snap.serial == metadata.serial && g_snap.kind == metadata.kind &&
        strcmp(g_snap.title, metadata.title) == 0 && memcmp(g_snap.ext, metadata.ext, sizeof metadata.ext) == 0 &&
        strcmp(g_snap.bio, metadata.bio) == 0,
        "snapshot title, extension state, and other metadata remain intact");

  /* A fresh draw records the same row at a new y; the next repaint must drop that generation too. */
  add_item(RP_IT_TEXT, g_pair_row, 150, 288, "new row 0 trait");
  CHECK(has_text(0, "new row 0 trait"), "fixture records the shifted replacement line");
  rp_pair_row(0);
  CHECK(count_text_group(0) == 0, "repeated redraws also retire the previous row generation");
  CHECK(has_text(1, "row 1 role") && has_text(0xff, "heading item") && count_type_group(RP_IT_RECT, 0) == 1,
        "repeated redraw preserves unrelated rows, heading, and non-text items");
}}

static void run_fallback_case(void) {{
  seed_snapshot();
  RpSnap before = g_snap;
  g_kind = RP_PAIRING;
  g_on = 0;
  g_dirty = 0;
  rp_pair_row(0);
  CHECK(memcmp(&g_snap, &before, sizeof before) == 0, "original pairing mode leaves snapshot items untouched");
  CHECK(g_dirty == 0, "original pairing mode does not dirty the native snapshot");
}}

static void run_other_page_case(void) {{
  seed_snapshot();
  RpSnap before = g_snap;
  g_kind = RP_TOP_DESIGNERS;
  g_on = 1;
  g_dirty = 0;
  rp_pair_row(0);
  CHECK(memcmp(&g_snap, &before, sizeof before) == 0, "other native pages leave snapshot items untouched");
  CHECK(g_pair_row == -1, "other native pages cannot leave a pairing row recording group active");
  CHECK(g_dirty == 0, "other native pages are not marked dirty by a pairing hook");
}}

static void run_invalid_row_case(void) {{
  seed_snapshot();
  RpSnap before = g_snap;
  g_kind = RP_PAIRING;
  g_on = 1;
  g_dirty = 0;
  rp_pair_row(16);
  CHECK(memcmp(&g_snap, &before, sizeof before) == 0, "invalid row index does not delete any snapshot items");
  CHECK(g_pair_row == -1, "invalid row index clears the active recording group");
  CHECK(g_dirty == 0, "invalid row index does not mark the snapshot dirty");
}}

int main(void) {{
  run_enabled_pairing_case();
  run_fallback_case();
  run_other_page_case();
  run_invalid_row_case();
  if (failures) {{
    fprintf(stderr, "FAIL: %d pairing snapshot regression checks\\n", failures);
    return 1;
  }}
  printf("PASS: pairing snapshot row-repaint regression\\n");
  return 0;
}}
"""


def find_vsvars() -> Path | None:
    candidates = [
        Path(r"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe"),
        Path(r"C:\Program Files\Microsoft Visual Studio\Installer\vswhere.exe"),
    ]
    for vswhere in candidates:
        if not vswhere.is_file():
            continue
        result = subprocess.run(
            [str(vswhere), "-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"],
            text=True,
            capture_output=True,
            check=False,
        )
        if result.returncode == 0 and result.stdout.strip():
            vars_bat = Path(result.stdout.strip()) / "VC" / "Auxiliary" / "Build" / "vcvarsall.bat"
            if vars_bat.is_file():
                return vars_bat
    return None


def compile_harness(source: Path, exe: Path, cwd: Path) -> None:
    if os.name == "nt":
        vars_bat = find_vsvars()
        if vars_bat:
            print("COMPILE: Visual C++ x86; standalone C fixture only")
            build_bat = cwd / "build-fixture.bat"
            build_bat.write_text(
                "@echo off\r\n"
                f'call "{vars_bat}" x86 >nul\r\n'
                "if errorlevel 1 exit /b %errorlevel%\r\n"
                f'cl /nologo /W4 /TC /Fe:"{exe}" "{source}"\r\n',
                encoding="utf-8",
            )
            result = subprocess.run(["cmd.exe", "/d", "/c", str(build_bat)], cwd=cwd, text=True, capture_output=True)
            if result.returncode:
                print(result.stdout, end="")
                print(result.stderr, end="", file=sys.stderr)
                fail(f"x86 C fixture compilation failed with exit {result.returncode}")
            return

    compiler = os.environ.get("CC")
    candidates = [compiler] if compiler else []
    candidates.extend(["cc", "gcc", "clang"])
    command = next((shutil.which(candidate) for candidate in candidates if candidate and shutil.which(candidate)), None)
    if not command:
        fail("no C compiler found; set CC or install the Visual C++ x86 tools")
    print(f"COMPILE: {Path(command).name}; standalone C fixture only")
    result = subprocess.run([command, "-std=c11", "-Wall", "-Wextra", "-o", str(exe), str(source)], cwd=cwd, text=True, capture_output=True)
    if result.returncode:
        print(result.stdout, end="")
        print(result.stderr, end="", file=sys.stderr)
        fail(f"C fixture compilation failed with exit {result.returncode}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2], help="SimGolf repository root")
    parser.add_argument(
        "--control-old-implementation",
        action="store_true",
        help="compile the pre-fix rp_pair_row body as a negative control; the regression checks should fail",
    )
    args = parser.parse_args()
    root = args.root.resolve()
    header_path, kind_header_path, source_path = root / HEADER, root / KIND_HEADER, root / SOURCE
    if not header_path.is_file() or not kind_header_path.is_file() or not source_path.is_file():
        fail(f"repository source missing under {root}")
    header = header_path.read_text(encoding="utf-8")
    kind_header = kind_header_path.read_text(encoding="utf-8")
    production = source_path.read_text(encoding="utf-8")
    function = extract_braced_function(production, r"\bvoid\s+rp_pair_row\s*\(\s*int\s+index\s*\)")
    if args.control_old_implementation:
        print("CONTROL: using the pre-fix rp_pair_row body; a failing regression result is expected", flush=True)
        function = PRE_FIX_FUNCTION

    with tempfile.TemporaryDirectory(prefix="simgolf-pairing-snapshot-") as tmp:
        tmp_path = Path(tmp)
        fixture = tmp_path / "pairing_snapshot_fixture.c"
        executable = tmp_path / ("pairing_snapshot_fixture.exe" if os.name == "nt" else "pairing_snapshot_fixture")
        map_header = (root / "port/src/port/ui/ui_course_map.h").read_text(encoding="utf-8")
        fixture.write_text(c_harness(header, kind_header, function, map_header), encoding="utf-8")
        compile_harness(fixture, executable, tmp_path)
        result = subprocess.run([str(executable)], cwd=tmp_path, text=True, capture_output=True, check=False)
        print(result.stdout, end="")
        print(result.stderr, end="", file=sys.stderr)
        return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
