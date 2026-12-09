# Sharing courses

Send a course to another player as one small file, and load courses other players sent you. Windows build.

## Share your course

1. Open a course (a career, a sandbox or a loaded save).
2. Open the page one of three ways: **Menu > Options... > Share**, the key **Shift+F11**, or the **Share** button on the start menu (that one opens the import tab).
3. On **Share this course**, check the name and type your designer name or handle. The page shows the overview picture and the facts that go into the file: property, region, holes, par and map size.
4. Press **Share course**. The game saves the course and writes `Shared Courses\<name>.sgcourse` next to your `Saved Games` folder, then opens the folder in Explorer with the file selected. Send that one file.

A taken file name gets " (2)", " (3)" and so on. Sharing never replaces an earlier file. Your designer name is remembered in `Shared Courses\designer.txt`.

## Load a shared course

1. Put the `.sgcourse` file into your `Shared Courses` folder (**Open folder** on the page opens it).
2. Open the page (see above) and pick **Load shared course**. Every file in the folder is listed with its picture, designer, holes and par. Select one to see the property, map size, date and game version.
3. Press **Import**. The course becomes a new save in `Saved Games`, named after the course. Open **Load Game** and play it.

Import adds files and never replaces one. If a save with that name exists, the new one is "Name (2)". A file that fails a check is listed in red with the reason and cannot be imported.

An imported course is a loadable save, not a property on your world map. A world-map site belongs to your own career: it has a purchase price and a place in your career's site table. Importing a layout into a site would skip the purchase, so the shared course stays a separate save. It does not touch your own courses or the "Own several courses" snapshots.

## Cash and progress

An imported course opens as a **sandbox visit**. The game sets the sandbox flag and the standard sandbox cash when the save loads, whatever the designer had. The designer's cash, ratings and history do not reach you, and nothing from it reaches your career. This is the safest default: a hand-edited file cannot hand out money, and a visitor cannot gain career progress from someone else's save.

The marker is a small file next to the save, `<name>.sve.shared.json` (a copy of the manifest). If you save the course again from inside the game, the new save keeps the sandbox state even without the marker.

What travels: the land, buildings, holes, paths, staff, golfers on the course, the clock, and the save's companion files (`.mods.toml`, `.clothing.txt`, `.path-styles`, `.camera-tiles`, `.living-club.json` and any other companion the game writes). What does not: your save list, other courses, your options and your mod list. A shared course that needs mods you do not have lists them in its `.mods.toml`; the game reports missing mods as it does for any save.

## The file format

A `.sgcourse` file is an ordinary zip (the game writes it without compression; other tools may compress it). You can open one with any zip tool. Format version 1:

| Entry | What it is |
| --- | --- |
| `manifest.json` | name, designer, site, region, holes, par, width, height, game version, creation time, and the size and SHA-256 of every other entry, plus a `content_sha256` over all of them |
| `thumbnail.png` | overview picture, 8-bit RGB or RGBA PNG, at most 2048 x 2048 (the game writes 400 x 200) |
| `course/course.sve` | the course save |
| `course/course.sve.<ext>` | the save's companion files |

## What the game checks before it writes anything

- The file is at most 24 MB, a single zip (no split, no zip64, no encryption, no trailing data), with at most 24 files and 40 MB unpacked.
- Every name is checked: no `..`, no leading or doubled slash, no backslash, no drive letter, no control or non-ASCII character, no Windows device name such as `CON` or `NUL`, no repeated name in any letter case.
- Only the four kinds of entry in the table are accepted. An extra file, such as an executable, rejects the whole package.
- The CRC of every entry, then the size and SHA-256 in the manifest, then the overall hash.
- The manifest: its format number (a newer format is refused), text lengths, number ranges, hash and date formats.
- A shared course made with another game version opens a warning on the page. It is not refused.

Files are written with create-new semantics, so a name that appears between the check and the write cannot be overwritten. If a write fails, only the files that import created are removed.

The checks live in `port/src/share/sgcourse.c`, with unit tests in `tests/native/test_sgcourse.c` (`sgcourse_tests` target): hash vectors, unsafe names, a corrupted zip at every cut point and under random bit flips, manifest edits, the round trip and the PNG encoder.

## For testers

- `sgctl call share_open_export`, `share_open_import` open the page; `share_export_now` exports the running course (the designer comes from the `SIMGOLF_SHARE_DESIGNER` environment variable).
- With `SIMGOLF_FRONTEND_LOG=1` the page logs `shareui: layout ...` with the centers of its buttons and rows.
- `port/tests/course_share_live.sh` runs the whole path on hidden games: export a course, import it in a fresh instance, load it, compare the holes, check sandbox mode and play a month.
- Automated runs never open Explorer (`SIMGOLF_MUTE` or `SIMGOLF_NO_SHELL`).
