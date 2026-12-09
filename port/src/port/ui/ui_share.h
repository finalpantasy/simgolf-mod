// Frosted Mint "Share courses" page (course sharing): export the running course to one .sgcourse file, and a list of
// the courses in the Shared Courses folder with their pictures and details, with an Import button. Draw side only;
// the host (port/share_frosted.c) fills ShareUi, carries out the requests and owns the textures.
#pragma once

#include <SDL.h>

#include "port/ui/ui_kit.h"

typedef struct ShareItem {
  char file[260];      // full path of the .sgcourse
  char title[64], designer[40], site[48], region[24], version[24], created[24];
  int holes, par, width, height, nfiles;
  unsigned size_kb;
  int ok;              // the package passed every check
  char err[160];       // when !ok: why
  char hash[17];       // first 16 hex digits of the content hash
  int warn;            // made with another game version
  char imported_as[64];   // a save with this content is already in Saved Games under this name
  SDL_Texture *thumb;     // host-owned, may be NULL
} ShareItem;

typedef struct ShareUi {
  int tab;                   // 0 share this course, 1 load a shared course
  int focus;                 // 1 name, 2 designer
  char name[64], designer[40];
  // the running course (host fills this when the page opens)
  int live_ok, l_holes, l_par, l_w, l_h;
  char l_site[48], l_region[24];
  SDL_Texture *preview;      // host-owned
  // the Shared Courses folder
  ShareItem *items;
  int nitems, selected;
  char folder[300];
  // status line under the buttons
  char status[260];
  int status_err;
  int busy;                  // an export or import is waiting for the game
  // requests for the host, cleared by it
  int req_close, req_export, req_import, req_refresh, req_folder;
  // layout log for the hidden test run (target pixels)
  UiRect log_close, log_name, log_designer, log_export, log_folder, log_tab[2], log_import, log_row[12], log_refresh;
  int log_nrows;
} ShareUi;

void ui_share_init(ShareUi *s);
void ui_share_draw(UiCtx *c, ShareUi *s, double now);
int ui_share_key(ShareUi *s, SDL_Keycode key, int mods);
