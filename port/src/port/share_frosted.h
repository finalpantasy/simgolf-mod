// The Share courses page, presenter side (course sharing). Native build only.
//
// ui/ui_share.c draws it; this file owns what needs the running game: the folder listing, the picture textures, the
// key queue, and the hand-off to the game thread (saving a course needs the game's own save routine and its memory).
// Like the Mods page it has no layer of its own: the Options layer (options_frosted.c) gives it frames and input.
#pragma once

#include <SDL.h>

#include "port/ui/ui_kit.h"

#ifdef __cplusplus
extern "C" {
#endif

// any thread. tab 0: share this course, 1: load a shared course
void sharep_open(int tab);
void sharep_close(void);
int sharep_is_open(void);
// render thread, inside ui_begin / ui_end of the Options layer
void sharep_draw(UiCtx *c, SDL_Renderer *r, int w, int h, double now, int in_game);
// game thread: a key press while the page is open (queued for the render thread). 1 = taken.
int sharep_key(const SDL_Event *e);
// game thread, once per course frame: does the work that needs the game (the overview, the save)
void sharep_game_frame(void);
void sharep_device_reset(void);
// game thread (bridge): export the running course now with the page's name and designer. 1 ok.
int sharep_export_now(const char *name, const char *designer);

#ifdef __cplusplus
}
#endif
