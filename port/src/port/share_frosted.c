// The Share courses page, presenter side, see share_frosted.h.
#pragma clang diagnostic error "-Wimplicit-function-declaration"

#include "port/share_frosted.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "port/course_share.h"
#include "port/hd_art.h"
#include "port/share_files.h"
#include "port/ui/ui_share.h"

static volatile int g_open, g_open_req, g_close_req, g_open_tab;

#define KQ 32
static struct { SDL_Keycode k; int mods; } g_kq[KQ];
static volatile unsigned g_kq_head, g_kq_tail;

// render thread
static ShareUi g_ui;
static ShareItem g_items[64];
static SDL_Texture *g_thumb[64];
static SDL_Texture *g_preview;
static SDL_Renderer *g_r;
static ShareFileInfo *g_list;
static int g_list_n;
static char g_last_file[260];   // the file the last export wrote (the folder opens with it selected)

// hand-off to the game thread
static volatile int g_live_req, g_live_ready, g_exp_req, g_exp_done, g_exp_ok;
static CourseLive g_live;
static char g_job_name[64], g_job_designer[40], g_exp_msg[300];

void sharep_open(int tab) {
  g_open_tab = tab;
  g_open_req = 1;
}
void sharep_close(void) { g_close_req = 1; }
int sharep_is_open(void) { return g_open || g_open_req; }

int sharep_key(const SDL_Event *e) {
  if (!sharep_is_open()) return 0;
  unsigned h = g_kq_head;
  if (h - g_kq_tail >= KQ) return 1;
  g_kq[h % KQ].k = e->key.keysym.sym;
  g_kq[h % KQ].mods = (int)e->key.keysym.mod;
  g_kq_head = h + 1;
  return 1;
}

// ------------------------------------------------------------------ textures and the list

static SDL_Texture *texture_from(const uint32_t *argb, int w, int h) {
  if (!g_r) return NULL;
  SDL_Texture *t = SDL_CreateTexture(g_r, SDL_PIXELFORMAT_ARGB8888, SDL_TEXTUREACCESS_STATIC, w, h);
  if (t) {
    SDL_UpdateTexture(t, NULL, argb, w * 4);
    SDL_SetTextureBlendMode(t, SDL_BLENDMODE_BLEND);
    SDL_SetTextureScaleMode(t, SDL_ScaleModeLinear);
  }
  return t;
}

static void free_list(void) {
  for (int i = 0; i < 64; i++) {
    if (g_thumb[i]) SDL_DestroyTexture(g_thumb[i]);
    g_thumb[i] = NULL;
  }
  share_list_free(g_list, g_list_n);
  g_list = NULL;
  g_list_n = 0;
  g_ui.items = NULL;
  g_ui.nitems = 0;
}

static void refresh_list(void) {
  char keep[260] = "";
  if (g_ui.selected >= 0 && g_ui.selected < g_list_n) snprintf(keep, sizeof keep, "%s", g_list[g_ui.selected].file);
  free_list();
  g_list_n = share_list(&g_list);
  if (g_list_n > 64) g_list_n = 64;
  g_ui.selected = g_list_n ? 0 : -1;
  for (int i = 0; i < g_list_n; i++) {
    const ShareFileInfo *f = &g_list[i];
    ShareItem *it = &g_items[i];
    memset(it, 0, sizeof *it);
    snprintf(it->file, sizeof it->file, "%s", f->file);
    it->ok = f->ok;
    snprintf(it->err, sizeof it->err, "%s", f->err);
    it->size_kb = f->size_kb;
    snprintf(it->imported_as, sizeof it->imported_as, "%s", f->imported_as);
    if (keep[0] && !strcmp(keep, f->file)) g_ui.selected = i;
    if (!f->ok) continue;
    snprintf(it->title, sizeof it->title, "%s", f->m.name);
    snprintf(it->designer, sizeof it->designer, "%s", f->m.designer);
    snprintf(it->site, sizeof it->site, "%s", f->m.site);
    snprintf(it->region, sizeof it->region, "%s", f->m.region);
    snprintf(it->version, sizeof it->version, "%s", f->m.game_version);
    snprintf(it->created, sizeof it->created, "%s", f->m.created);
    it->holes = f->m.holes, it->par = f->m.par, it->width = f->m.width, it->height = f->m.height, it->nfiles = f->m.nfiles;
    snprintf(it->hash, sizeof it->hash, "%.16s", f->m.content_sha256);
#ifdef SIMGOLF_VERSION
    it->warn = strcmp(f->m.game_version, SIMGOLF_VERSION) != 0;
#endif
    int w = 0, h = 0;
    uint32_t *px = f->png ? sc_png_decode(f->png, f->png_n, &w, &h) : NULL;
    if (px) {
      g_thumb[i] = texture_from(px, w, h);
      free(px);
    }
    it->thumb = g_thumb[i];
  }
  g_ui.items = g_items;
  g_ui.nitems = g_list_n;
}

static void load_designer(void) {
  char dir[800], path[900];
  if (!share_dir(dir, sizeof dir)) return;
  snprintf(path, sizeof path, "%s\\designer.txt", dir);
  FILE *f = fopen(path, "rb");
  if (!f) return;
  char b[48] = "";
  size_t n = fread(b, 1, sizeof b - 1, f);
  fclose(f);
  b[n] = 0;
  for (char *p = b; *p; p++)
    if (*p == '\r' || *p == '\n') *p = 0;
  snprintf(g_ui.designer, sizeof g_ui.designer, "%s", b);
}

static void save_designer(void) {
  char dir[800], path[900];
  if (!share_dir(dir, sizeof dir)) return;
  snprintf(path, sizeof path, "%s\\designer.txt", dir);
  FILE *f = fopen(path, "wb");
  if (!f) return;
  fputs(g_ui.designer, f);
  fclose(f);
}

static void close_page(void) {
  g_open = g_open_req = 0;
  if (g_preview) SDL_DestroyTexture(g_preview);
  g_preview = NULL;
  g_ui.preview = NULL;
  free_list();
  fprintf(stderr, "shareui: closed\n");
  fflush(stderr);
}

// ------------------------------------------------------------------ the layout log (tests)

static void log_layout(int w, int h, double now) {
  static int on = -1;
  static double last;
  if (on < 0) on = getenv("SIMGOLF_FRONTEND_LOG") != NULL || getenv("SIMGOLF_OPTIONS_LOG") != NULL || getenv("SIMGOLF_MODS_LOG") != NULL;
  if (!on || now - last < 700) return;
  last = now;
  char line[1800];
  int o = snprintf(line, sizeof line, "shareui: layout target %dx%d tab %d live %d items %d sel %d", w, h, g_ui.tab, g_ui.live_ok, g_ui.nitems, g_ui.selected);
#define PUT(nm, r) \
  if ((r).w > 0) o += snprintf(line + o, sizeof line - (size_t)o, " %s %.0f,%.0f", nm, (r).x + (r).w / 2, (r).y + (r).h / 2)
  PUT("close", g_ui.log_close);
  PUT("tab_share", g_ui.log_tab[0]);
  PUT("tab_load", g_ui.log_tab[1]);
  if (g_ui.tab == 0) {
    PUT("name", g_ui.log_name);
    PUT("designer", g_ui.log_designer);
    PUT("export", g_ui.log_export);
  } else {
    PUT("import", g_ui.log_import);
    PUT("refresh", g_ui.log_refresh);
    for (int i = 0; i < g_ui.log_nrows && i < 12; i++) {
      char nm[24];
      snprintf(nm, sizeof nm, "row%d", i);
      PUT(nm, g_ui.log_row[i]);
    }
  }
  PUT("folder", g_ui.log_folder);
#undef PUT
  snprintf(line + o, sizeof line - (size_t)o, " end");
  fprintf(stderr, "%s\n", line);
  fflush(stderr);
}

// ------------------------------------------------------------------ frame

void sharep_draw(UiCtx *c, SDL_Renderer *r, int w, int h, double now, int in_game) {
  g_r = r;
  if (g_close_req) {
    g_close_req = 0;
    close_page();
    return;
  }
  if (g_open_req) {
    g_open_req = 0;
    g_open = 1;
    char name[64], designer[40];
    int keep = g_ui.name[0];
    snprintf(name, sizeof name, "%s", g_ui.name);
    snprintf(designer, sizeof designer, "%s", g_ui.designer);
    ui_share_init(&g_ui);
    if (keep) snprintf(g_ui.name, sizeof g_ui.name, "%s", name);
    if (designer[0]) snprintf(g_ui.designer, sizeof g_ui.designer, "%s", designer);
    else load_designer();
    g_ui.tab = g_open_tab;
    if (!in_game && g_ui.tab == 0) g_ui.tab = 1;   // nothing to share from the start menu
    share_dir(g_ui.folder, sizeof g_ui.folder);
    refresh_list();
    g_live_ready = 0;
    g_ui.live_ok = 0;
    if (in_game) g_live_req = 1;
    g_kq_tail = g_kq_head;
    fprintf(stderr, "shareui: opened (%s), %d shared courses in %s\n", in_game ? "in a game" : "start menu", g_list_n, g_ui.folder);
    fflush(stderr);
  }
  if (!g_open) return;
  if (g_live_ready) {   // the game thread has looked at the course
    g_live_ready = 0;
    if (g_live.ok) {
      g_ui.live_ok = 1;
      g_ui.l_holes = g_live.holes, g_ui.l_par = g_live.par, g_ui.l_w = g_live.width, g_ui.l_h = g_live.height;
      snprintf(g_ui.l_site, sizeof g_ui.l_site, "%s", g_live.site);
      snprintf(g_ui.l_region, sizeof g_ui.l_region, "%s", g_live.region);
      if (!g_ui.name[0]) snprintf(g_ui.name, sizeof g_ui.name, "%s", g_live.name);
      if (g_preview) SDL_DestroyTexture(g_preview);
      uint32_t *px = (uint32_t *)malloc((size_t)CS_THUMB_W * CS_THUMB_H * 4);
      if (px) {
        for (int i = 0; i < CS_THUMB_W * CS_THUMB_H; i++)
          px[i] = 0xff000000u | (uint32_t)g_live.rgb[i * 3] << 16 | (uint32_t)g_live.rgb[i * 3 + 1] << 8 | g_live.rgb[i * 3 + 2];
        g_preview = texture_from(px, CS_THUMB_W, CS_THUMB_H);
        free(px);
      }
      g_ui.preview = g_preview;
    }
  }
  if (g_exp_done) {
    g_exp_done = 0;
    g_ui.busy = 0;
    g_ui.status_err = !g_exp_ok;
    if (g_exp_ok) {
      snprintf(g_last_file, sizeof g_last_file, "%s", g_exp_msg);
      const char *base = strrchr(g_exp_msg, '\\');
      snprintf(g_ui.status, sizeof g_ui.status, "Shared. Your file is Shared Courses\\%s. Send that one file to anyone.", base ? base + 1 : g_exp_msg);
      share_open_folder(g_ui.folder, g_exp_msg);
      refresh_list();
    } else snprintf(g_ui.status, sizeof g_ui.status, "%s", g_exp_msg);
  }
  while (g_kq_tail != g_kq_head) {
    unsigned t = g_kq_tail;
    ui_share_key(&g_ui, g_kq[t % KQ].k, g_kq[t % KQ].mods);
    g_kq_tail = t + 1;
  }
  ui_share_draw(c, &g_ui, now);
  if (g_ui.req_export) {
    g_ui.req_export = 0;
    if (g_ui.live_ok && !g_ui.busy) {
      snprintf(g_job_name, sizeof g_job_name, "%s", g_ui.name);
      snprintf(g_job_designer, sizeof g_job_designer, "%s", g_ui.designer);
      save_designer();
      g_ui.busy = 1;
      g_ui.status[0] = 0;
      g_exp_req = 1;
    }
  }
  if (g_ui.req_import) {
    g_ui.req_import = 0;
    if (g_ui.selected >= 0 && g_ui.selected < g_list_n && g_list[g_ui.selected].ok) {
      char saved[64], err[200] = "";
      if (share_import(g_list[g_ui.selected].file, saved, sizeof saved, err, sizeof err)) {
        snprintf(g_ui.status, sizeof g_ui.status, "Imported as \"%s\". Open Load Game to play it. It opens as a sandbox course.", saved);
        g_ui.status_err = 0;
        fprintf(stderr, "shareui: imported %s as %s\n", g_list[g_ui.selected].file, saved);
        refresh_list();
      } else {
        snprintf(g_ui.status, sizeof g_ui.status, "Not imported: %s", err);
        g_ui.status_err = 1;
        fprintf(stderr, "shareui: import refused: %s\n", err);
      }
      fflush(stderr);
    }
  }
  if (g_ui.req_refresh) {
    g_ui.req_refresh = 0;
    refresh_list();
  }
  if (g_ui.req_folder) {
    g_ui.req_folder = 0;
    share_open_folder(g_ui.folder, g_last_file[0] && g_ui.tab == 0 ? g_last_file : NULL);
  }
  log_layout(w, h, now);
  if (g_ui.req_close) {
    g_ui.req_close = 0;
    close_page();
  }
}

void sharep_device_reset(void) {
  for (int i = 0; i < 64; i++) {
    if (g_thumb[i]) SDL_DestroyTexture(g_thumb[i]);
    g_thumb[i] = NULL;
    g_items[i].thumb = NULL;
  }
  if (g_preview) SDL_DestroyTexture(g_preview);
  g_preview = NULL;
  g_ui.preview = NULL;
}

// ------------------------------------------------------------------ game thread

void sharep_game_frame(void) {
  if (g_live_req) {
    g_live_req = 0;
    course_share_live(&g_live);
    g_live_ready = 1;
  }
  if (g_exp_req) {
    g_exp_req = 0;
    g_exp_ok = course_share_export(g_job_name, g_job_designer, g_exp_msg, sizeof g_exp_msg);
    g_exp_done = 1;
  }
}

int sharep_export_now(const char *name, const char *designer) {
  char msg[300];
  int ok = course_share_export(name, designer, msg, sizeof msg);
  fprintf(stderr, "share: export %s: %s\n", ok ? "ok" : "failed", msg);
  fflush(stderr);
  return ok;
}
