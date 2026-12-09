# Releasing

Every release goes through one gate before it is published: `tools/release/qa.sh`.
It runs the checks that used to be done by hand, takes a fixed set of screenshots,
and writes a report. Do not publish while it exits non-zero.

```
tools/release/qa.sh                      # the whole gate, about 15 minutes
tools/release/qa.sh --only soak,newgame-50
tools/release/qa.sh --list               # every step id, phase, timeout
```

The report is `build/qa/<version>/report.html` (one self-contained file: tables,
the soak chart and the screenshot grid) and `report.md` (the same without the
grid). `results.json` holds the numbers, `logs/<step>.log` the output of each
step. The exit code is 1 when a required step fails or times out.

## What you need

- The build environment from `tools/env.sh` (`TOOLS_EXT`, `SIMGOLF_LLVM`), a
  configured `build/release` (`cmake --preset release`, with `-DSIMGOLF_SDL2=...`
  the first time), `build/gen`, and `art_local/release-*` for the package.
- `cmake`, `cargo`, `node` and Git Bash on PATH. Put other tool folders first
  with `--path-prepend DIR` (repeatable) or `QA_PATH="dirA;dirB"`.
- `build/release/image/` (the game's `golf.bin` and `jgld.bin`, made by Setup
  from the disc). The package has no game files, so the QA copies this folder
  into the unpacked app it runs.
- The original game's files: `--game DIR`, `QA_GAME` or `SGCTL_GAME`.
- The Showcase Resort v3 save: `--save FILE`, `QA_SAVE`, or
  `fixtures/saves/Showcase Resort v3*.sve`. It is not in git.

The game only ever runs through sgctl on its hidden desktop, one at a time, muted,
at below-normal priority. Every other child process also runs at below-normal
priority and has a timeout; on a timeout the QA ends the process tree by PID.

## Steps

| Phase | Step ids | What |
|---|---|---|
| 0, parallel | `build`, `sgctl-build` | `tools/gen_patches.sh` and `cmake --build build/release`; `cargo build` of sgctl (needs `call async=1`, so the installed copy is not used) |
| 1, parallel | `cargo-sgctl`, `cargo-genpatch`, `cargo-qa` | cargo tests |
| | `purchase-guard`, `clothing-rgb`, `fast-scan` | `port/tests/course_purchase_guard.sh`, `port/tests/clothing_rgb.sh`, `port/tests/fast_scan_equiv.c` built and run |
| | `t-*` | the unit-test exes in `build/release` (mods, modconfig, data, living, modmgr, ui, ui rounded images, ui text, place drag, roster, environment) |
| | `t-modrepo`, `t-sgcourse`, `controller-map`, `career-unit` | `modrepo_tests` (shipped mod zips match `mods/index.json`), `sgcourse_tests`, `port/tests/controller_map.sh`, `port/tests/career.sh` |
| 2, serial | `package`, `package-check` | `tools/release/package.sh <version>`, then: zip under 2 GiB, `sha256sum -c`, required files present, no game files, `setup.sh` has LF endings, `app/ui/updates.json` parses, names this version, equals `data/updates.json` and the top of `tools/release/public/CHANGELOG.md` |
| 3, serial, game | `arrival-slots`, `tournament` | `port/tests/sgctl/arrival_slots.sg`; `tournament.sg` when it exists (skipped otherwise) |
| | `career`, `controller`, `modbrowser`, `course-share` | `career.sg`, `controller.sg`, `modbrowser_setup.sh` + `modbrowser.sg`, `course_share_live.sh` (export, import, open and play a course) |
| | `newgame-50`, `newgame-158` | `sgctl newgame sandbox` `ready_ms`, best of `--runs` (default 2) at 50x50 and, with `SIMGOLF_MAP_SCALE=10`, 158x158 |
| | `soak` | `sgctl soak months=3` on the Showcase Resort v3 save: memory, ticks per second, golfers over time |
| | `screenshots` | the fixed screenshots against `tests/qa/baseline` |

The game steps run the unpacked package (`dist/release/stage/.../app`), so they
test what players get. `--exe PATH` runs another build instead.

`ui_tests` used to fail 7 checks and `modconfig_tests` needed an argument. Both
were runner problems: `ui_tests` writes `build/tmp/ui_test.png` (the QA makes the
folder) and `modconfig_tests catalog` is its standalone mode (the other modes are
driven by `tests/mods/modconfig_units.py`). A step can be listed as a known failure
in `steps.rs` (`known: Some("why")`); it then shows as KNOWN and does not fail the
gate. None are listed today.

## Screenshots

Seven pictures from four scenes (`tests/qa/scenes/*.sg`, plain sgctl
scripts): the start menu in Frosted Mint and in Original, the course screen with
the HUD in both, a golfer profile page, a course close-up and the world map (the land map, `FUN_004587a0`, opened by a game call). They
are taken with `sgctl shot hd=1`, the picture the HD presenter shows, with the
game paused.

Each picture is shrunk to at most 400 px wide and compared with
`tests/qa/baseline/<name>.png` in CIE Lab after a 3x3 blur. A pixel counts as
changed above delta E 8. A shot fails when its changed share is over its limit
(2% for the start menus, profile and map, 5% for the course screens and the
close-up) or its mean delta E is over 2. Golfer speech bubbles and walkers move
between runs, so the course limits are not zero. The diff image shows the current
frame dimmed with the changed pixels in red; the report shows baseline, current
and diff side by side.

Two things in the shots move between runs even when the game is paused at the
same tick: the popup message card that fades in at the top right of the course,
and a toast over the Frosted start menu. Those areas are masked (copied from the
baseline before the comparison, see `MASK` constants in `steps.rs`). A scene is
tried up to three times, because on a busy PC a game start now and then misses
its clock; the logs of every attempt are kept. `--break-shot NAME` paints a white
box over the middle of that screenshot, to prove the gate fails:

```
tools/release/qa.sh --only screenshots --skip build,sgctl-build --break-shot course_frosted
```

When a change to the look is intended, run the QA, read the report, then
`tools/release/qa.sh --only screenshots --update-baseline`, look at the PNGs
in `tests/qa/baseline/` (`git diff --stat` and an image viewer) and commit them.
Keep them small: they are 400 px wide on purpose.

## New course time and the previous release

`newgame-50` and `newgame-158` store `ready_ms` in `newgame.json`. The report
compares them with the newest other folder under `build/qa/` (or `--prev DIR`)
and marks a slowdown over 25% in red. This is a warning, not a failure: wall
time on a busy PC swings by a factor of two, so read it with the soak's ticks per
second and run again when in doubt. To compare with an older release, run its
exe once: `tools/release/qa.sh --only newgame-50,newgame-158 --version 0.1.43 --exe <old golf.exe>`,
then the new build.

## Options

`--only`, `--skip`, `--version`, `--repo`, `--exe`, `--game`, `--save`, `--sgctl`,
`--runs`, `--soak-months`, `--prev`, `--path-prepend`, `--update-baseline`, `--break-shot`,
`--timeout-scale` (see `--help`).

## After the gate

Publish only from a commit whose QA report passed: attach nothing from `build/qa`
to the release, but keep the folder with the release notes. The zip and its
`.sha256` come from `dist/release/` (the `package` step made them).
