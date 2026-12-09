# Mods screen

[Modding guide](README.md) / Mods screen

## Configure a mod in the game

Select a mod, then choose **Configure** in its details panel. Use the arrows
beside a named choice to change it. Each setting explains what it does and
whether it applies immediately, after a restart, or only to a new course.
Scroll inside the panel to see more settings. No file editing is needed.

The built-in catalog covers 42 choices across 15 mods, including camera
controls, golfer names and thoughts, balls, path help, construction, course
lights, and presentation. Cut content and the game bridge have no additional
player settings. Other mods without catalog entries say that configuration
is unavailable rather than displaying a raw file editor.

Configuration saves automatically and is shared by profiles that load that
mod. **Apply changes** and **Undo changes** still control only the mod list
and profiles. Configuration controls remain disabled until their mod is
enabled and loaded. A disabled mod and the Vanilla profile do not apply these
saved choices; enabling the mod again restores them. Changes made through
the normal Options page update the same choice. Unrecognized existing
values show as **Custom** and are preserved until explicitly changed.

For developers, `data/ui/mod_settings.json` supplies labels, guidance, safe
choices and timing. The build copies it beside the executable under `ui/`;
the release packager includes that directory. Invalid catalogs are rejected
with a visible unavailable message. Settings use `config.<mod>.<setting>`
entries in the normal options store. They never rewrite a mod's own files.

The in-game mod manager is a Frosted Mint page to turn mods on and off, order them, see
conflicts and missing dependencies, and keep profiles. It is the screen version of `tools/modctl`:
every decision comes from the platform's resolver (`mods_resolve`), nothing is re-implemented in the UI,
and what it saves is the same `mods/load_order.toml` modctl writes.

## Opening it

- Start menu: the **Mods** pill, left of Options.
- Options page (wrench menu's "Options..." in a running game, or F12): the **Mods** button in its header.
- **Shift+F12** anywhere (rebindable in Options > Controls, action "Open the Mods screen").
- Esc closes it. With changes you have not applied it asks: Apply and close, Discard, or Keep editing.
- A running game stands still while it is open.

## Browse mods

**Browse mods** (top right of the Mods screen) opens the Mod browser: a list of mods published in the index, a details
panel with a picture, the download size and the game version it needs, and buttons to **Install**, **Update**, **Turn on or off**
and **Uninstall**. It reads the index when it opens and has a **Refresh** button. It is disabled while the Mods screen has
unapplied changes. Publishing is described in [Sharing a mod](SHARING.md#publishing-to-the-mod-index).

## What it shows

Per mod: picture (`icon` in mod.toml, else `preview.png` in the mod folder, else a letter), name, version,
author, one line of description, load position, an on/off switch, up and down buttons and a drag handle.
Badges: **Conflict**, **Missing dependency**, **Incompatible**, **Needs restart**, **Changes saves**,
**Needed by another mod**, **Broken mod.toml**.

Organise: search box (all words, any of name, id, author, description, tags), sort (Name, Author, Newest,
Load order, Enabled first), chips (All, Enabled, Disabled, Conflicts, and one chip per tag).
The Conflicts chip lists every mod with a conflict, a missing dependency, an incompatibility or a broken
mod.toml. Dragging the handle (or the up/down buttons) changes the order in the profile; the mod that loads
later wins a conflict. Keys: Up/Down select, Enter toggles, typing searches.

Details of the selected mod: full description, what it needs (with ready / turned off / not installed), what
it does not work with, the resolver's conflict lines (key, who sets what, who wins) and notes, what it
changes (`[touches]`), **Open folder**, and its links (`homepage`, `[links]`; http and https only).

Profiles: the pill at the top lists them (vanilla first, read only, always empty). **New** (empty, or a copy
of the mods that are on), **Duplicate**, **Rename**, **Delete**. Names are 1-32 letters, digits, `-` or `_`.

## Nothing is applied silently

Every change is a draft in memory. **Apply changes** writes `load_order.toml` (the active profile and every
profile's list); **Undo changes** drops the draft. Mods load at start, so after Apply the footer says the
change takes effect after a restart (also when a mod is already running with another order). mods.ini
switches are read like the game does at start, so the screen shows what the next start will load.

## mod.toml keys it reads (all optional)

```toml
tags = ["economy", "visual"]          # categories, filter chips
icon = "icon.png"                     # inside the mod folder (default preview.png), up to 2048 px
homepage = "https://example.com"
changes_saves = true                  # saves made with it need it to load right: shows a badge
[links]
"Report a problem" = "https://example.com/issues"
```

## Code and internal tests

Test and gallery paths below describe the internal development suite; some
are absent from the public export. See [Testing](TESTING.md).

- `port/src/mods/modmgr.c/.h`: the model (scan, draft, resolve, view, edits, profiles, apply). No drawing.
- `port/src/port/ui/ui_mods.c/.h`: the page (kit components). `port/src/port/mods_frosted.c`: icons,
  keys, folder and link opening (skipped in automated runs: `SIMGOLF_MUTE` or `SIMGOLF_NO_SHELL`), layout log
  (`SIMGOLF_MODS_LOG=1`). It rides on the Options layer, the presenter's top layer.
- `tests/ui/test_modmgr.c` (check.sh stage "mod manager: unit tests"): search, filters, sort, order and
  profile edits, apply. `tests/native/modsui.sh`: the hidden, muted run on a private copy of the mods folder.
- Gallery pages `mods-*` at 1080p and 4K (`ui_gallery --only mods`).
- Sample mods: `mods/sample_cheap_bar` (a data tweak), `sample_bar_tips` (needs it), `sample_pricey_bar`
  (conflicts with the cheap one), `sample_fancy_menu` (missing dependency, changes saves). All off by default.

## Older updater compatibility

The release includes new built-in manifests under `ui/builtin-mods/` as well
as the normal mods folder. Discovery reads this compatibility folder only
for IDs absent from the installed mods folder. Existing and customized
mods, profiles and load order stay untouched. Merely discovering an optional
mod never enables it; Vanilla remains empty.
