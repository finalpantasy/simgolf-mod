# sgctl

Drive a live game of the port from the command line, from scenario scripts, or
from a chat as an MCP server. sgctl starts golf.exe on a hidden desktop, muted,
at below-normal priority, and talks to it over the in-game bridge
(`port/src/port/bridge.c`). It needs no game-side changes, so it also works on
older builds.

Build: `cargo build --release --manifest-path tools/sgctl/Cargo.toml`
(the binary is `tools/sgctl/target/release/sgctl.exe`).

## Quick start

```
sgctl launch exe=build/release/golf.exe save="&AutoSave1"   # or newgame=sandbox
sgctl golfers                       # slot, name, sex, hole, mood, needs...
sgctl edit golfer 3 mood=10 card[2]=4
sgctl set money=250000
sgctl ban 18                        # profile 18 quits for good
sgctl month                         # jump to the next month change and run it
sgctl save mytest
sgctl shot                          # PNG of the current 800x600 frame
sgctl shot hd=1                     # what the HD presenter shows (Frosted Mint screens); pause first
sgctl stop
```

`sgctl help` lists every command. Records come from
`port/src/port/debug_layouts.inc` (golfer, hole, member, staff; `sgctl fields
golfer` shows them) and named values from `data/symbols.json` (`sgctl
symbols`), so the tool, the debug overlay and the RE notes use the same names.

## Instances

Each game gets a folder `build/sgctl/<id>` (s1, s2, ...; `%LOCALAPPDATA%\sgctl` when sgctl
runs outside a checkout, `SGCTL_HOME` to override): its own user folder,
mods.ini, golf.log and screenshots. The last one launched is current; `-i ID`
or `use ID` picks another. A game is ended after `minutes=` (default 10). `stop`
asks it to quit and then ends it by PID. sgctl never kills by image name.

`launch` options: `exe=`, `game=` (default: a mirror of `game/`), `save=` (a
name in the game's Saved Games or a path; companions travel with it),
`newgame=sandbox|easy|medium|hard|pro`, `mods=` (a file, or ini text such as
`"[gameplay]\ngolfers_return_chance=100"`), `env="K=V;K=V"`.

## Scripts

One command per line (or `;` separated). Lines starting with `#` are comments.
`${name}` and `${name:default}` take the run's `key=value` arguments. A script
stops at its first failure, or reports every failure with `continue=1`. Games it
launched are stopped at the end unless `keep=1`. Exit code 1 on failure.

```
sgctl run port/tests/sgctl/fixes_0139.sg exe=build/release/golf.exe
```

`repeat N [until <ref> <op> <value>]` ... `end` runs the lines between up to N times and stops once the `until` check passes; a line starting with `?` inside may fail without stopping the script.

`expect <ref> <op> <value>` checks:

| ref | example |
| --- | --- |
| `state.NAME` | `expect state.money >= 100000` |
| `TABLE[i].FIELD` | `expect member[18].gone == 0` |
| `last.PATH` | `expect last.alive == 1` (the previous command's result) |
| `count:TABLE` | `expect count:golfer > 3` (records in use; `where=` filters) |
| `file:PATH` | `expect file:"Saved Games/x.srf" re ^Type=\w+` (relative to the instance's user folder) |
| `log` | `expect log contains golfer profile 18 returns` |

Ops: `== != < <= > >= & !& contains` (`&` is "any of these bits set"; `expect state.game_flags & 0x200000`); for `file:` and `log` also `line` (glob per
line), `re` (regex), `!line`, `!re`, `!contains`, `exists`.

## MCP

`sgctl mcp` serves every command as a tool named `sg_<command>` over stdio.
Arguments are `{"args": [...words], "key": value}`, as on the command line,
plus `instance` to pick a game. `sg_shot` returns the PNG as an image. Games
the server launched are stopped when it exits.

```
claude mcp add sgctl -- A:\path\to\sgctl.exe mcp
```

## Limits

- Time jumps: `month` moves the clock to just before the month change, so
  month-end code runs but the skipped ticks do not. `advance` plays every tick
  in turbo (about 20 ticks a second; a month is 1024 ticks) and stops with an
  error if the clock stalls behind a report or dialog.
- `load` and `launch save=` click through the title menu (Continue, the save's
  row, Load). Only the first 18 saves in name order are reachable.
- `save` calls the game's save routine directly. The port's companion files
  (`.mods.toml`, camera) come from the UI path and are not written.
- `call` runs any golf.exe function on the game thread. A wrong address or
  argument can crash the game; that only ends the instance.
- `call <addr|hook> async=1` queues the call and returns a ticket at once; the game runs it after the bridge returns to its loop, so a modal screen it opens (the world map) does not hold the bridge. `call_result <ticket>` polls it (queued, running while the modal loop is open, done with the result). `hooks` lists the mod-side functions `call` takes by name (course_switch_prepare_purchase, ...).

## Soak test

`sgctl soak` is a pre-release check: it starts a hidden, muted, below-normal
game, loads a save (or starts a sandbox course), runs it at turbo for N game
months, samples every 5 s and stops the game. Exit code 1 on a crash (process
gone), a hang (clock stuck for `stall` s; report and award dialogs that stop
the clock are dismissed first), working set or committed memory over a limit
(the 4 GB address space of v0.1.40), committed memory growing too fast per
game month (least-squares slope after a 20% warm-up), a low median ticks per
second, too few golfers, or too few months finished inside `max_minutes`.

```
tools/release/soak.sh                       # SOAK_EXE/SOAK_GAME/SOAK_SAVE/SOAK_MONTHS, report in build/soak-report.json
sgctl soak months=6 save="Showcase Resort.sve" exe=build/release/golf.exe game=<original game files> min_golfers=10
```

Options and defaults: `months=6 max_minutes=10 sample=5 stall=30
max_ws_mb=3072 max_commit_mb=3584 max_growth_mb_month=48 min_tps=5
min_golfers=0 out=report.json samples=1` (samples=1 prints every sample).
`mods=` and `env=` pass through to launch, so a mods.ini can raise load.
A month is 1024 ticks, and turbo runs about 20 ticks a second, so plan about a
minute per month. `exe` must sit next to its `image/` and `data/` folders.
