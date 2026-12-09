# Sharing a mod

[Modding guide](README.md) / Sharing

Ship one mod folder, an installation README and a clear version. Players should be able to install, identify, disable and remove it without replacing their whole mod setup.

## Archive layout

```text
cheaper-snacks-1.0.0.zip
  cheaper_snacks/
    mod.toml
    README.md
    LICENSE
    data/
      buildings.json
```

Extraction into the install's `mods` folder must produce `mods/cheaper_snacks/mod.toml`. Avoid a second wrapper folder such as `mods/cheaper-snacks-1.0.0/cheaper_snacks/mod.toml`.

There is no `modctl pack`. Use an ordinary ZIP archive (for example `tar -a -c -f cheaper_snacks-1.0.0.zip cheaper_snacks` on Windows 10 and later, which writes a ZIP). The in-game Mod browser installs ZIPs listed in the mod index, see [Publishing to the mod index](#publishing-to-the-mod-index). Do not include someone else's `load_order.toml`, `mods.ini`, `options.ini` or `golf.ini`: those are the player's choices.

## Mod README template

```markdown
# Cheaper Snacks

Version: 1.0.0
Tested with: SimGolf Remastered 0.1.17 on Windows

## Changes
Snack Bar base construction cost becomes $5,000.
Visit income rises from $500 to $600.
Site preparation and building-level adjustments still apply.

## Install
Extract cheaper_snacks into the mods folder beside the game executable.
Enable Cheaper Snacks in the Mods screen, apply, and restart.

## Compatibility
Changes buildings.snack_bar.cost and buildings.snack_bar.income.
Another mod setting either field can change the result through load order.

## Saves and removal
Back up your save and its companion files before testing.
Disable the mod, apply and restart before removing its folder.
Removing it restores the original table values; it does not refund purchases
or reverse money already earned while it was enabled.

## Support
Report the game version, mod version, resolved load order and relevant log lines.
```

Replace the compatibility and save sections with facts you have tested. State dependencies, required restart, new-course requirements, language/encoding limits and any irreversible effects. Include a screenshot only when it helps show the actual change, captured from the version you shipped.

## Save compatibility

The `.sve.mods.toml` companion records mod IDs and versions and binds to the save by size and CRC-32. It enables warnings; it does not store the mod itself, replay old settings or migrate content. In 0.1.17 it also records optional balance rules; see
[save rules](CONTENT.md#save-rules). Copy it with the save. Other companion files, such as camera metadata, should travel with the save too.

Table-only mods do not by themselves require a new save format, but their effects can persist in a course's finances or state. Expanded maps and staff are separate engine features that can add format extensions. Original executables and older builds may not read those saves. See [staff save compatibility](STAFF.md) and test the actual save you intend others to use. Disabling mods cannot remove format extensions already written to a save.

## Before uploading

- Install the ZIP into a clean test mods folder and verify its actual extracted layout.
- Check the manifest, data, conflicts, enabled behavior, disabled behavior and save/reload.
- Keep only your mod's files. Exclude game data, saves, extracted sprites, original sounds, mapped images, binaries derived from the game and decompiler output.
- Give your original contributions a license, and credit dependencies. The port's MIT license does not grant permission to redistribute SimGolf's assets.
- Use a public handle in authorship fields. Remove personal paths, private logs, credentials and other people's data.
- Publish the tested mod version and state known limits. If distributing a custom program build, include its source changes and the relevant license notices.

Host the mod in your own repository or propose it through a pull request to this project. Source contributions follow [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Publishing to the mod index

The in-game **Mod browser** (Mods screen, **Browse mods**) lists the mods in `mods/index.json` of this repository,
read from `https://raw.githubusercontent.com/finalpantasy/simgolf-mod/main/mods/index.json` when the page opens.
Nothing is requested before that. Players can install, update, turn on and off, and uninstall from it.

To list a mod, send a pull request that adds the ZIP and one entry:

1. Build the ZIP in the layout above: `<id>/mod.toml` at the top (or `mod.toml` at the top of the ZIP). The `id` in
   `mod.toml` must equal the index `id`. Keep it small: 64 MB at most, 4000 files, 128 MB unpacked.
2. Put it in `mods/index-packages/<id>-<version>.zip` (or host it anywhere over https and use that URL).
3. Add an entry to `mods/index.json`. Get the checksum and size from the ZIP itself, after it is final:

   ```text
   sha256sum cheaper_snacks-1.0.0.zip              # Git Bash
   (Get-FileHash cheaper_snacks-1.0.0.zip).Hash    # PowerShell (use lower case in the index)
   ```

```json
{
  "format": 1,
  "mods": [
    {
      "id": "cheaper_snacks",
      "name": "Cheaper snacks",
      "author": "your-public-handle",
      "version": "1.0.0",
      "description": "Snack Bar costs $5,000. Changes table numbers only.",
      "download_url": "https://raw.githubusercontent.com/finalpantasy/simgolf-mod/main/mods/index-packages/cheaper_snacks-1.0.0.zip",
      "sha256": "76ddb6d65b8aa15ab333daf9dbef4ac90a15ab7c3bacdc06071adb1bf5d19ead",
      "size": 1160,
      "min_game_version": "0.1.43",
      "screenshot_url": ""
    }
  ]
}
```

| Field | Rule |
| --- | --- |
| `id` | Lowercase letters, digits, `_` and `-`, at most 47 characters. Also the folder name `mods/<id>`. |
| `name`, `author`, `description` | Shown in the list and the details. Use a public handle for `author`, never a real name or a path. |
| `version` | Semantic version. A higher version than the installed one shows **Update available**. Publish a new ZIP and raise this; never change a ZIP in place. |
| `download_url` | `https://` only. A path relative to the index (`pkg/a.zip`) is allowed and resolved against the index address. |
| `sha256` | Required, 64 hex digits of the ZIP file. |
| `size` | Required, the ZIP's size in bytes. The download must match it exactly. |
| `min_game_version` | Optional. Older games show **Needs newer game** and do not install it. |
| `screenshot_url` | Optional, `https://`, a PNG up to 3 MB. Shown on the details page. |

An entry with a missing or wrong field is skipped (the rest of the index still loads), and the game log says which one
("modbrowser: index ... skipped: entry 3 (id): reason"). A bare JSON array of entries is accepted in place of the object.

### What the browser checks

- Only `https` addresses. A plain `http` or `file` address in an entry makes the entry invalid.
- The download must have the listed size and sha256, or nothing is installed.
- Every file name in the ZIP is checked first: no `..`, absolute paths, drive letters or `:` streams, reserved
  Windows names, symbolic links, encrypted files or a second wrapper folder. One bad name refuses the whole ZIP.
- The ZIP is unpacked into a hidden staging folder inside `mods`, `mod.toml` is read, and its `id` must match the index entry.
  Only then is it moved to `mods/<id>`. Files never land outside `mods/<id>`.
- A small marker, `mods/<id>/.modrepo`, records what the browser installed. **Uninstall** and **Update** only touch
  folders that carry it, so a mod you made by hand or one that came with the game is never replaced or deleted.
- Installing does not turn a mod on and changes no other mod's files. **Turn on** edits the active profile; the
  game still needs a restart, as on the Mods screen.

### Testing an index locally

`SIMGOLF_MODS_INDEX=<address>` replaces the index address for tests and also allows `file:///` and loopback
(`http://127.0.0.1`) download addresses, nothing else. `SIMGOLF_MODS_DIR` points the game at a private mods folder.
`port/tests/sgctl/modbrowser_setup.sh <work>` prepares such a folder from the repository index and
`port/tests/sgctl/modbrowser.sg` drives the screen on the hidden desktop. The unit tests (`modrepo_tests <repo root>
<scratch>`) check that every shipped ZIP matches its entry's size and sha256, so a stale entry fails the build.
