// The mod browser, presenter side (mod browser, first version). Native build only.
//
// ui/ui_modbrowse.inc draws the page and sets requests in ModBrowse; this file carries them out on
// worker threads (index, install, screenshot) so the game never waits on the network, and applies the
// finished results on the render thread. Everything it may write is decided by mods/modrepo.c: https
// only, a sha256 and size from the index, zip names checked, files only under mods/<id>.
//
//   index address   https://raw.githubusercontent.com/finalpantasy/simgolf-mod/main/mods/index.json
//   SIMGOLF_MODS_INDEX=<file: or http://127.0.0.1 url or path>   replaces it for tests; it also
//                    allows file: and loopback download URLs, nothing else. Without it only https works.
//   Nothing is requested until the player opens Browse mods.
#pragma once

#include <SDL.h>

#include "port/ui/ui_mods.h"

#ifdef __cplusplus
extern "C" {
#endif

// Fills game_version, mods_dir and index_host. Call when the page opens.
void mb_setup(ModBrowse *b, const char *mods_dir);
// Render thread, once per frame while the Mods screen is open. Returns 1 when the mods folder changed
// (install, update, uninstall), so the caller reloads its model and calls ui_mods_browse_refresh.
int mb_poll(ModBrowse *b, SDL_Renderer *r, double now);
// Frees the index and the pictures (the Mods screen closed).
void mb_shutdown(ModBrowse *b);

#ifdef __cplusplus
}
#endif
