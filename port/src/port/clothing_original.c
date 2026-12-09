// Golfer clothing colors on the Original-style (not Frosted Mint) profile page.
//
// Golf draws the Original profile page itself. This adds a small native layer over it: a caption and three buttons
// (Shirt, Pants, Hat, each with a swatch of the chosen color) in the page's empty corner under the bio, and the same
// RGB picker the Frosted Mint page uses (ui_pages.c). The look follows the 2002 page: gold buttons, a cream panel,
// dark navy lettering. Choices go through the same store and companion file as the Frosted page (golf/clothing_rgb.c).
//
// Game thread: pco_page / pco_frame (reports_game.c). Render thread: draw and input.
#include "port/clothing_original.h"

#include <SDL.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#include "port/dialogs_frosted.h"
#include "port/golf/clothing_rgb.h"
#include "port/hd_native.h"
#include "port/host.h"
#include "port/reports_frosted.h"
#include "port/runtime.h"
#include "port/ui/ui_kit.h"


static SDL_mutex *g_lock;
static int g_registered, g_failed;
static UiCtx *g_ui;

// shared state, under g_lock
static int g_open, g_sub, g_edit, g_profile = -1;
static double g_seen;
static uint32_t g_rgb[3];
static int g_mask;
static RpAction g_q[8];
static int g_qn;

// render thread only
static float g_vx, g_vy, g_px = 1;
static UiRect g_btn[3];
static int g_have_rects, g_shown;
static int g_last_profile = -2;

static void lock(void) { if (g_lock) SDL_LockMutex(g_lock); }
static void unlock(void) { if (g_lock) SDL_UnlockMutex(g_lock); }

// ---------------------------------------------------------------- game thread

void pco_page(int open) {
  lock();
  g_open = open;
  g_sub = g_edit = 0;
  g_profile = -1;
  g_qn = 0;
  g_seen = host_now_ms();
  unlock();
}

void pco_nested(int sub, int edit) {
  lock();
  if (sub >= 0) g_sub = sub;
  if (edit >= 0) g_edit = edit;
  unlock();
}

void pco_frame(int profile) {
  RpAction acts[8];
  int n = 0;
  lock();
  g_seen = host_now_ms();
  g_profile = profile;
  g_mask = 0;
  for (int part = 0; part < 3; part++) {
    g_rgb[part] = 0x808080;
    if (clothing_rgb_get(profile, part, &g_rgb[part])) g_mask |= 1 << part;
  }
  n = g_qn;
  memcpy(acts, g_q, sizeof acts[0] * (size_t)n);
  g_qn = 0;
  unlock();
  for (int i = 0; i < n; i++) {
    int part = ((unsigned)acts[i].arg >> 24) & 3, enabled = ((unsigned)acts[i].arg >> 26) & 1;
    clothing_rgb_set(profile, part, (unsigned)acts[i].arg & 0xffffff, enabled);
    fprintf(stderr, "clothing: original page profile %d part %d %s %06x\n", profile, part, enabled ? "set" : "default",
            (unsigned)acts[i].arg & 0xffffff);
  }
}

// ---------------------------------------------------------------- render thread

// The 2002 page's colors on top of the kit's tokens: gold buttons with dark lettering, cream panels, navy text.
static void original_tokens(UiTokens *t) {
  char base[1024];
  snprintf(base, sizeof base, "%s", port_host_path("/ui/frosted_mint.toml"));
  ui_tokens_load_all(t, base, NULL, 0);
  UiColor cream = {236, 227, 196, 255}, navy = {38, 34, 88, 255}, ink = {40, 32, 20, 255}, gold1 = {255, 214, 64, 255},
          gold2 = {244, 168, 0, 255}, line = {62, 58, 118, 255};
  t->glass_blur = 0;
  t->glass_fill = t->glass_fill_strong = t->glass_solid = cream;
  t->glass_border = line;
  t->glass_highlight = (UiColor){255, 250, 225, 255};
  t->text_primary = navy;
  t->text_secondary = (UiColor){86, 80, 120, 255};
  t->text_tertiary = (UiColor){110, 104, 140, 255};
  t->text_on_accent = ink;
  t->accent = gold2;
  t->accent_grad = (UiGrad){gold1, gold2, 180};
  t->accent_soft = (UiColor){250, 232, 160, 255};
  t->accent_soft_text = ink;
  t->divider = (UiColor){160, 150, 120, 255};
  t->surface_inset = (UiColor){222, 212, 176, 255};
  t->surface_inset_border = line;
  t->tile_fill = (UiColor){214, 203, 164, 255};
  t->tile_fill_on = (UiColor){250, 232, 160, 255};
  t->seg_track = (UiColor){214, 203, 164, 255};
  t->meter_track = (UiColor){190, 180, 146, 255};
  t->meter_grad = (UiGrad){(UiColor){92, 88, 168, 255}, (UiColor){54, 50, 110, 255}, 180};
  t->scrim = (UiColor){20, 18, 50, 150};
  t->radius_panel = 14;
  t->radius_control = 8;
}

static float page_scale(int h, float px) {
  (void)h;
  float s = px / 1.4f;   // the picker's 570 x 610 design pixels come to about 400 x 435 canvas pixels
  return s < 0.5f ? 0.5f : s;
}

static void swatch(UiCtx *c, UiRect r, int has, uint32_t rgb) {
  UiDraw *d = ui_drawer(c);
  float rad = ui_s(c, 4);
  if (has) uid_rrect(d, r, rad, (UiColor){(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, 255});
  else {   // not chosen: the outfit the game generated, shown as a split
    uid_rrect(d, r, rad, (UiColor){250, 246, 230, 255});
    uid_line(d, r.x + r.w * 0.2f, r.y + r.h * 0.8f, r.x + r.w * 0.8f, r.y + r.h * 0.2f, ui_s(c, 2), (UiColor){120, 110, 150, 255});
  }
  uid_rrect_stroke(d, r, rad, ui_s(c, 1.2f), (UiColor){40, 32, 20, 255});
}

static void draw(const HdUiFrame *f, void *user) {
  (void)user;
  if (g_failed) return;
  int open, sub, edit, profile, mask;
  uint32_t rgb[3];
  lock();
  open = g_open;
  sub = g_sub;
  edit = g_edit;
  profile = g_profile;
  mask = g_mask;
  memcpy(rgb, g_rgb, sizeof rgb);
  unlock();
  int show = open && !sub && !edit && profile >= 0 && clothing_rgb_enabled() && !dlg_game_active();
  g_shown = show;
  if (!show) {
    if (ui_clothing_picker_is_open() && !open) ui_clothing_picker_close();
    if (g_ui) ui_skip_frame(g_ui);
    g_have_rects = 0;
    return;
  }
  if (profile != g_last_profile) {
    ui_clothing_picker_close();
    g_last_profile = profile;
  }
  if (!g_ui) {
    UiTokens t;
    original_tokens(&t);
    char fonts[1024];
    snprintf(fonts, sizeof fonts, "%s", port_host_path("/fonts/plus-jakarta-sans"));
    g_ui = ui_create(f->renderer, &t, fonts);
    if (!g_ui) {
      g_failed = 1;
      return;
    }
    ui_debug_name(g_ui, "clothing-original");
    fprintf(stderr, "ui: Original profile clothing layer on\n");
  }
  int w = 0, h = 0;
  if (f->target) SDL_QueryTexture(f->target, NULL, NULL, &w, &h);
  else SDL_GetRendererOutputSize(f->renderer, &w, &h);
  g_vx = (float)f->view.x;
  g_vy = (float)f->view.y;
  g_px = f->px > 0 ? f->px : 1;
  ui_begin(g_ui, f->target, w, h, page_scale(h, g_px), f->target, f->now_ms);
  const UiTokens *t = ui_tokens(g_ui);
  float k = g_px;
  // The empty corner of golf's page under the bio (canvas 486..702 by 196..240).
  UiRect cap = ui_rect(g_vx + 488 * k, g_vy + 196 * k, 214 * k, 13 * k);
  ui_text_in(g_ui, cap, UI_TYPE_CAPTION, (UiColor){20, 36, 200, 255}, "Clothes: any color", 0);
  static const char *names[] = {"Shirt", "Pants", "Hat"};
  RpAction act = {0};
  int got = 0;
  for (int part = 0; part < 3; part++) {
    UiRect r = ui_rect(g_vx + (488 + part * 73) * k, g_vy + 212 * k, 68 * k, 24 * k);
    g_btn[part] = r;
    char key[16];
    snprintf(key, sizeof key, "orig.rgb%d", part);
    int click = ui_button(g_ui, ui_id(key), r, names[part], UI_ICON_NONE, UI_BTN_PRIMARY, 0);
    UiRect sw = ui_rect(r.x + 6 * k, r.y + 5 * k, 14 * k, 14 * k);
    swatch(g_ui, sw, (mask >> part) & 1, rgb[part]);
    if (click && !ui_clothing_picker_is_open()) ui_clothing_picker_open(part, (mask >> part) & 1, rgb[part]);
  }
  g_have_rects = 1;
  if (ui_clothing_picker_is_open()) got = ui_clothing_picker_draw(g_ui, &act);
  (void)t;
  ui_end(g_ui);
  if (got) {
    lock();
    if (g_qn < 8) g_q[g_qn++] = act;
    unlock();
  }
}

static int input(SDL_Event *e, int course, void *user) {
  (void)user, (void)course;
  if (!g_ui || !g_shown) return 0;
  UiEvent u = {0};
  switch (e->type) {
    case SDL_KEYDOWN:
    case SDL_KEYUP:
      if (ui_clothing_picker_is_open() && e->key.keysym.sym == SDLK_ESCAPE) {   // Esc closes the picker, not the page
        if (e->type == SDL_KEYDOWN && !e->key.repeat) ui_clothing_picker_close();
        return 1;
      }
      return 0;
    case SDL_MOUSEMOTION:
      if (!e->motion.windowID) return 0;
      u.kind = UI_EV_MOVE;
      break;
    case SDL_MOUSEBUTTONDOWN:
    case SDL_MOUSEBUTTONUP:
      if (!e->button.windowID) return 0;
      u.kind = e->type == SDL_MOUSEBUTTONDOWN ? UI_EV_DOWN : UI_EV_UP;
      u.button = e->button.button;
      break;
    case SDL_MOUSEWHEEL:
      return ui_clothing_picker_is_open() && e->wheel.windowID;
    case SDL_WINDOWEVENT:
      if (e->window.event == SDL_WINDOWEVENT_LEAVE || e->window.event == SDL_WINDOWEVENT_FOCUS_LOST) ui_input_reset(g_ui);
      return 0;
    default:
      return 0;
  }
  u.x = g_vx + ((float)hd_raw_mouse_x + 0.5f) * g_px;
  u.y = g_vy + ((float)hd_raw_mouse_y + 0.5f) * g_px;
  int to = ui_route_event(g_ui, &u);
  return to == UI_ROUTE_UI;   // over a button or the picker: ours; anywhere else the page keeps it
}

void pco_early(void) {
  if (!g_lock) g_lock = SDL_CreateMutex();
  if (g_registered) return;
  g_registered = hd_ui_add_layer(draw, NULL) && hd_ui_add_input(input, NULL);
  if (!g_registered) g_failed = 1;
}
