// Course sharing, the game side: see port/course_share.h and docs/SHARING_COURSES.md.
#pragma clang diagnostic error "-Wimplicit-function-declaration"
#ifndef __EMSCRIPTEN__
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "port/fs.h"
#include "port/grid.h"
#include "port/course_share.h"
#include "port/share_files.h"
#include "share/sgcourse.h"

// The generated Ghidra header redefines CRT types, so this file declares the one original function it calls.
void FUN_0040b4a0(char *name);

#ifndef SIMGOLF_VERSION
#define SIMGOLF_VERSION "dev"
#endif

#define VALUE(a) (*(volatile int32_t *)(uintptr_t)(a))
#define BYTE(a) (*(volatile int8_t *)(uintptr_t)(a))
enum { SITE_SIZE = 0x2e };

static const char *const k_region[4] = {"Parkland", "Desert", "Tropical", "Links"};

static void copy_ascii(char *dst, size_t cap, const char *src) {
  size_t k = 0;
  for (; src && *src && k + 1 < cap; src++)
    if ((unsigned char)*src >= 0x20 && (unsigned char)*src < 0x7f) dst[k++] = *src;
  dst[k] = 0;
}

static void site_name(char *out, size_t cap) {
  int site = VALUE(0x59bf90);
  out[0] = 0;
  if (site < 0 || site >= 17) return;
  int tag = (uint8_t)BYTE(0x571ff4 + site * SITE_SIZE);
  copy_ascii(out, cap, (const char *)(uintptr_t)(0x4c1ea8 + tag * 0x82 + 1));
}

static void course_name(char *out, size_t cap) {
  int16_t custom = *(volatile int16_t *)(uintptr_t)0x59d81c;
  out[0] = 0;
  if (custom >= 0 && custom < 0x4000) copy_ascii(out, cap, (const char *)(uintptr_t)(0x56fcb0 + custom));
  if (!out[0]) site_name(out, cap);
}

void course_share_live(CourseLive *out) {
  memset(out, 0, sizeof *out);
  if (VALUE(0x834170) == 0 || g_map_w < 1 || g_map_h < 1 || g_map_w > 160 || g_map_h > 160) return;
  out->ok = 1;
  out->width = g_map_w;
  out->height = g_map_h;
  ScHole holes[18];
  memset(holes, 0, sizeof holes);
  for (int i = 0; i < 18; i++) {
    uintptr_t p = 0x575ab0 + (uintptr_t)(i + 1) * 0x208;
    int par = *(volatile int8_t *)p;
    if (par <= 0) continue;
    out->holes++;
    out->par += par;
    holes[i].active = 1;
    holes[i].x[0] = (float)VALUE(p + 8);
    holes[i].y[0] = (float)VALUE(p + 12);
    holes[i].n = 1;
    uintptr_t plan = 0x59ae80 + (uintptr_t)(i + 1) * 24;
    for (int j = 1; j >= 0; j--) {
      int px = VALUE(plan + 8 + j * 8), py = VALUE(plan + 12 + j * 8);
      if (px < 0 || py < 0 || px >= g_map_w * 1024 || py >= g_map_h * 1024) continue;
      holes[i].x[holes[i].n] = (float)px / 1024.0f;
      holes[i].y[holes[i].n++] = (float)py / 1024.0f;
      break;
    }
    holes[i].x[holes[i].n] = (float)VALUE(p + 24);
    holes[i].y[holes[i].n++] = (float)VALUE(p + 28);
  }
  int cells = g_map_w * g_map_h;
  uint8_t *tiles = (uint8_t *)malloc((size_t)cells), *path = (uint8_t *)malloc((size_t)cells);
  if (tiles && path) {
    const uint8_t *t = (const uint8_t *)grid_translate(0x5722e8);
    const uint16_t *f = (const uint16_t *)grid_translate(0x53caf0);
    for (int i = 0; i < cells; i++) { tiles[i] = t[i]; path[i] = (f[i] & 0x20) != 0; }
    sc_thumb_render(tiles, path, g_map_w, g_map_h, holes, 18, out->rgb, CS_THUMB_W, CS_THUMB_H);
  }
  free(tiles);
  free(path);
  course_name(out->name, sizeof out->name);
  site_name(out->site, sizeof out->site);
  int theme = *(volatile uint8_t *)(uintptr_t)0x5a34e0;
  snprintf(out->region, sizeof out->region, "%s", theme >= 0 && theme < 4 ? k_region[theme] : "");
}

int course_share_export(const char *name, const char *designer, char *msg, size_t n) {
  static CourseLive live;
  ScPack pack;
  memset(&pack, 0, sizeof pack);
  course_share_live(&live);
  if (!live.ok) { snprintf(msg, n, "No course is open. Load or start a course first."); return 0; }
  char nm[64], who[40], err[200] = "";
  if (!sc_clean_text(name, nm, sizeof nm) && !sc_clean_text(live.name, nm, sizeof nm)) strcpy(nm, "My course");
  if (!sc_clean_text(designer, who, sizeof who)) who[0] = 0;
  const char *scratch = "&Course_share";
  crt_reset_last_save_write();
  FUN_0040b4a0((char *)scratch);
  if (crt_last_save_write() != 1) { share_remove_save(scratch); snprintf(msg, n, "The game could not save the course."); return 0; }
  int ok = share_collect_save(scratch, &pack, err, sizeof err);
  share_remove_save(scratch);
  if (!ok) { snprintf(msg, n, "%s", err); return 0; }
  uint8_t *png = NULL;
  size_t pn = 0;
  if (sc_png_encode(live.rgb, CS_THUMB_W, CS_THUMB_H, &png, &pn)) sc_pack_add(&pack, "thumbnail.png", png, (uint32_t)pn);
  free(png);
  ScManifest m;
  memset(&m, 0, sizeof m);
  m.format = SC_FORMAT;
  snprintf(m.name, sizeof m.name, "%s", nm);
  snprintf(m.designer, sizeof m.designer, "%s", who);
  snprintf(m.site, sizeof m.site, "%s", live.site);
  snprintf(m.region, sizeof m.region, "%s", live.region);
  snprintf(m.game_version, sizeof m.game_version, "%s", SIMGOLF_VERSION);
  time_t now = time(NULL);
  struct tm *tm = gmtime(&now);
  if (tm) strftime(m.created, sizeof m.created, "%Y-%m-%dT%H:%M:%SZ", tm);
  else strcpy(m.created, "1970-01-01T00:00:00Z");
  m.site_index = VALUE(0x59bf90);
  m.holes = live.holes;
  m.par = live.par;
  m.width = live.width;
  m.height = live.height;
  sc_manifest_hash(&m, &pack);
  char *json = sc_manifest_json(&m);
  if (!json || !sc_pack_add(&pack, "manifest.json", json, (uint32_t)strlen(json))) {
    free(json);
    sc_pack_free(&pack);
    snprintf(msg, n, "Out of memory.");
    return 0;
  }
  free(json);
  // The same checks an importer runs: never write a file we would refuse ourselves.
  ScManifest back;
  if (!sc_pack_check(&pack, &back, err, sizeof err)) { sc_pack_free(&pack); snprintf(msg, n, "Not shared: %s", err); return 0; }
  char stem[48], full[300];
  if (!sc_file_stem(nm, stem, 40)) strcpy(stem, "My course");
  ok = share_write_package(&pack, stem, full, sizeof full, err, sizeof err);
  sc_pack_free(&pack);
  if (!ok) { snprintf(msg, n, "%s", err); return 0; }
  fprintf(stderr, "course-share: exported %s (%d holes, par %d, %dx%d)\n", full, live.holes, live.par, live.width, live.height);
  snprintf(msg, n, "%s", full);
  return 1;
}

// An imported course is somebody else's state: their cash and progress must not carry into your career. It opens as a
// sandbox visit (sandbox flag, the standard sandbox cash) however it was saved.
void course_share_loaded(const char *save_path) {
  if (!share_is_imported_save(save_path)) return;
  VALUE(0x59e7b8) |= 0x1000000;
  VALUE(0x571fd4) = 10000;
  fprintf(stderr, "course-share: %s is an imported course: opened as a sandbox\n", save_path);
}
#endif
